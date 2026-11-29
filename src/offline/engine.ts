import { ApiError, errorMessage } from '../api';
import type {
  AttendanceUpdate,
  DashboardSummary,
  Gateway,
  Invitation,
  Roster,
  Session,
  Settings,
  User,
} from '../types';
import { can, uid } from '../types';
import {
  applyChanges,
  applyResults,
  attendanceKey,
  emptyWorkspace,
  nextBatch,
  queueAttendance,
  resolveMutation,
  visibleRoster,
} from './state';
import type {
  Change,
  Mutation,
  PendingStudent,
  MutationResult,
  ServerAttendance,
  WorkspaceData,
} from './state';
import { readWorkspace, writeWorkspace } from './database';
import { applyQuranReceipt, quranBatch, quranKey, queueQuran } from './quran';
import type { QuranRecord } from './quran';
import type { QuranProgressInput } from '../domain-types';
import { validateProgress } from '../progress';

interface Bootstrap {
  quran_progress?: QuranRecord[];
  schema_version: number;
  cursor: number;
  tahfiz: Settings;
  sessions: Session[];
  attendance: ServerAttendance[];
}
function scopeSignature(user: User) {
  return [
    user.role,
    user.sheikh_id,
    user.tahfiz?.restrict_sheikh_student_access !== false,
    !!user.attendance_all_students_access,
  ].join(':');
}
export interface EngineView {
  dashboardError?: string;
  data: WorkspaceData;
  syncing: boolean;
  online: boolean;
  error: string | null;
  revision: number;
}
export class OfflineEngine {
  private scope: string;
  private closed = false;
  private listeners = new Set<() => void>();
  private writes: Promise<void> = Promise.resolve();
  private flight: Promise<void> | null = null;
  private scheduled?: ReturnType<typeof setTimeout>;
  private studentFlight: Promise<void> | null = null;
  private failures = 0;
  private retryAfter = 0;
  view: EngineView;
  private constructor(
    readonly client: Gateway,
    readonly tenant: number,
    data: WorkspaceData,
  ) {
    this.scope = `${client.accountKey}:${tenant}`;
    this.view = {
      data,
      syncing: false,
      online: true,
      error: null,
      revision: 0,
    };
  }
  static async open(client: Gateway, user: User) {
    const cached = await readWorkspace(
      `${client.accountKey}:${user.tahfiz_id}`,
    );
    const engine = new OfflineEngine(
      client,
      user.tahfiz_id!,
      cached || emptyWorkspace(user),
    );
    // A changed role/scope must not keep another membership's roster visible.
    if (cached && scopeSignature(cached.user) !== scopeSignature(user)) {
      engine.view.data = {
        ...emptyWorkspace(user),
        queue: cached.queue.map(p => ({ ...p, issue: 'scope_changed' })),
        studentQueue: cached.studentQueue,
        quranQueue: cached.quranQueue?.map(p => ({
          ...p,
          issue: 'scope_changed',
        })),
      };
    } else engine.view.data.user = user;
    return engine;
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private notify() {
    if (this.closed) return;
    this.view = { ...this.view, revision: this.view.revision + 1 };
    this.listeners.forEach(fn => fn());
  }
  dispose() {
    this.closed = true;
    clearTimeout(this.scheduled);
    this.listeners.clear();
  }
  setOnline(online: boolean) {
    this.view.online = online;
    this.notify();
    if (online) void this.autoSync();
  }
  request<T>(path: string, options: RequestInit = {}) {
    return this.client.request<T>(path, {
      ...options,
      headers: { ...options.headers, 'X-Tahfiz-ID': String(this.tenant) },
    });
  }
  private mutate(fn: (data: WorkspaceData) => void): Promise<void> {
    const operation = this.writes
      .catch(() => {})
      .then(async () => {
        if (this.closed) return;
        const next: WorkspaceData = JSON.parse(JSON.stringify(this.view.data));
        fn(next);
        await writeWorkspace(this.scope, next);
        if (this.closed) return;
        this.view.data = next;
        this.notify();
      });
    this.writes = operation;
    return operation;
  }
  async edit(sessionId: number, updates: AttendanceUpdate[]) {
    await this.mutate(data =>
      queueAttendance(data, sessionId, updates, this.client.deviceId),
    );
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => {
      void this.autoSync();
    }, 800);
  }
  async editQuran(sessionId: number, values: QuranProgressInput) {
    validateProgress(values);
    await this.mutate(data => {
      const roster = data.rosters[sessionId];
      if (
        !data.settings.progress_tracking_enabled ||
        !roster?.quran_progress_enabled ||
        roster.is_confirmed ||
        !!roster.archived_at ||
        !can(data.user, 'halaqat.record')
      )
        throw new Error('متابعة القرآن غير متاحة أو الحلقة مؤكدة.');
      if (
        !roster.sheikh_groups.some(g =>
          g.students.some(
            s =>
              s.id === values.student_id && s.quran_progress_enabled === true,
          ),
        )
      )
        throw new Error('الطالب ليس ضمن طلاب الحلقة.');
      if (!data.quranEntries)
        throw new Error(
          'حمّل بيانات متابعة القرآن أولاً قبل التسجيل دون اتصال.',
        );
      data.quranQueue = queueQuran(
        data.quranQueue || [],
        data.quranEntries,
        { ...values, session_id: sessionId },
        this.client.deviceId,
      );
    });
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => {
      void this.autoSync();
    }, 800);
  }
  async resolveQuran(key: string, keepLocal: boolean) {
    await this.mutate(data => {
      const related = (data.quranQueue || []).filter(q => q.entity_key === key);
      const issue = related.find(q => q.issue);
      const latest = related.at(-1);
      if (!issue || !latest) return;
      data.quranEntries ||= {};
      if (issue.server) data.quranEntries[key] = issue.server;
      else delete data.quranEntries[key];
      data.quranQueue = data.quranQueue!.filter(q => q.entity_key !== key);
      if (keepLocal)
        data.quranQueue = queueQuran(
          data.quranQueue,
          data.quranEntries,
          latest.values,
          this.client.deviceId,
        );
    });
    void this.sync();
  }
  async editStudent(
    sessionId: number,
    studentId: number,
    patch: Partial<AttendanceUpdate>,
  ) {
    await this.mutate(data => {
      const student = visibleRoster(data, sessionId)
        ?.sheikh_groups.flatMap(g => g.students)
        .find(s => s.id === studentId);
      if (!student) throw new Error('تعذر العثور على الطالب.');
      queueAttendance(
        data,
        sessionId,
        [
          {
            student_id: studentId,
            status: student.status,
            notes: student.notes || null,
            sheikh_id: student.sheikh_id,
            ...patch,
          },
        ],
        this.client.deviceId,
      );
    });
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => {
      void this.autoSync();
    }, 800);
  }
  async resolve(key: string, keepLocal: boolean) {
    if (keepLocal) {
      if (!this.view.online)
        throw new Error(
          'اتصل بالإنترنت لتحميل أحدث نسخة قبل إعادة إرسال تعديلك.',
        );
      const failed = this.view.data.queue.find(
        p => p.entity_key === key && p.issue,
      );
      if (!failed) return;
      if (failed.issue === 'scope_changed')
        throw new Error(
          'تغيرت صلاحيات الحساب. راجع البيانات مع المدير قبل إعادة التسجيل.',
        );
      const id = failed.values.session_id;
      const reviewed =
        failed.server === undefined
          ? this.view.data.attendance[key]
          : failed.server;
      await this.loadRoster(id);
      const bootstrap = await this.request<Bootstrap>(
        '/sync/v1/bootstrap?history_days=90',
      );
      let changedSinceReview = false;
      await this.mutate(data => {
        const latest = data.queue.filter(p => p.entity_key === key).at(-1);
        if (!latest) return;
        const roster = data.rosters[id];
        if (roster.is_confirmed || roster.archived_at)
          throw new Error(
            'الحلقة مؤكدة. أعد فتحها أولاً أو استخدم نسخة الخادم.',
          );
        if (
          !roster.sheikh_groups.some(g =>
            g.students.some(s => s.id === latest.values.student_id),
          )
        )
          throw new Error('الطالب لم يعد ضمن طلاب الحلقة.');
        const settings = { ...data.settings, ...bootstrap.tahfiz };
        if (!settings.attendance_statuses?.includes(latest.values.status))
          throw new Error(
            'تغيرت حالات الحضور. اختر حالة صالحة قبل إعادة الإرسال.',
          );
        const current = bootstrap.attendance.find(
          a => a.session_id === id && a.student_id === latest.values.student_id,
        );
        if (current) data.attendance[key] = current;
        else delete data.attendance[key];
        const issue = data.queue.find(p => p.entity_key === key && p.issue)!;
        if ((current?.revision || 0) !== (reviewed?.revision || 0)) {
          issue.server = current || null;
          changedSinceReview = true;
          return;
        }
        issue.issue = 'revision_conflict';
        issue.server = current || null;
        resolveMutation(data, key, true, this.client.deviceId);
      });
      if (changedSinceReview)
        throw new Error(
          'تغيرت نسخة الخادم منذ آخر مراجعة. راجع النسخة المحدثة أدناه ثم اختر من جديد. تعديلاتك المحلية محفوظة.',
        );
      await this.sync();
      return;
    }
    await this.mutate(data =>
      resolveMutation(data, key, keepLocal, this.client.deviceId),
    );
    void this.sync();
  }
  async draft(section: string, values: Partial<Settings>) {
    await this.mutate(data => {
      data.settingsDrafts[section] = values;
    });
  }
  async resource<T>(path: string): Promise<T> {
    if (!this.view.online) {
      const cached = this.view.data.resources?.[path];
      if (!cached)
        throw new Error(
          'هذه البيانات لم تُحمّل على الجهاز بعد. اتصل بالإنترنت لتحميلها.',
        );
      return cached.value as T;
    }
    let value: T;
    try {
      value = await this.request<T>(path);
    } catch (error) {
      if (error instanceof ApiError && [403, 404].includes(error.status))
        await this.mutate(data => {
          if (data.resources) delete data.resources[path];
        });
      throw error;
    }
    await this.mutate(data => {
      data.resources ||= {};
      data.resources[path] = { value, fetchedAt: new Date().toISOString() };
    });
    return value;
  }
  async formDraft(key: string, value: unknown, expected?: unknown) {
    await this.mutate(data => {
      data.formDrafts ||= {};
      if (
        expected !== undefined &&
        JSON.stringify(data.formDrafts[key]) !== JSON.stringify(expected)
      )
        return;
      if (value === undefined) delete data.formDrafts[key];
      else data.formDrafts[key] = value;
    });
  }
  async uploadStudentPhoto(
    id: number,
    file: { uri: string; name: string; type: string },
  ) {
    if (!this.view.online)
      throw new Error('رفع الصورة يحتاج إلى اتصال بالإنترنت.');
    if (this.client.demo)
      return this.publish(`/students/${id}/upload-pic`, { uri: file.uri });
    const form = new FormData();
    form.append('file', file as unknown as Blob);
    return this.request(`/students/${id}/upload-pic`, {
      method: 'POST',
      body: form,
    });
  }
  async publish<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
    if (!this.view.online)
      throw new Error(
        'المسودة محفوظة على الجهاز. نشر هذا التغيير يحتاج إلى اتصال بالإنترنت.',
      );
    return this.request<T>(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async invitations() {
    const invitations = await this.request<Invitation[]>('/invitations/');
    await this.mutate(data => {
      data.invitations = invitations;
    });
  }
  async saveSettings(section: string, values: Partial<Settings>) {
    if (!this.view.online)
      throw new Error(
        'المسودة محفوظة على الجهاز. اتصل بالإنترنت لحفظ إعدادات التحفيظ المشتركة.',
      );
    const settings = await this.request<Settings>('/tahfiz/settings', {
      method: 'PUT',
      body: JSON.stringify(values),
    });
    await this.mutate(data => {
      data.settings = settings;
      data.user.tahfiz = { ...data.user.tahfiz, ...settings };
      delete data.settingsDrafts[section];
    });
    if (!this.closed) await this.client.cacheUser?.(this.view.data.user);
  }
  async loadRoster(id: number) {
    const roster = await this.request<Roster>(`/sessions/${id}/attendance`);
    const students = roster.sheikh_groups.flatMap(g => g.students);
    const missingRevision = students.some(
      s =>
        s.attendance_id !== null &&
        s.revision === undefined &&
        !this.view.data.attendance[attendanceKey(id, s.id)],
    );
    // Older API versions omit revisions in rosters. Fetch their baseline once;
    // existing membership rows must never be submitted as new revision-zero rows.
    const fallback = missingRevision
      ? await this.request<Bootstrap>('/sync/v1/bootstrap?history_days=90')
      : undefined;
    await this.mutate(data => {
      data.rosters[id] = roster;
      for (const row of fallback?.attendance || [])
        if (row.session_id === id)
          data.attendance[attendanceKey(id, row.student_id)] = row;
      for (const student of students) {
        if (student.attendance_id !== null && student.revision !== undefined)
          data.attendance[attendanceKey(id, student.id)] = {
            id: student.attendance_id,
            session_id: id,
            student_id: student.id,
            revision: student.revision,
            status: student.status,
            notes: student.notes || null,
            sheikh_id: student.sheikh_id,
          };
      }
      const session = data.sessions.find(s => s.id === id);
      if (session) Object.assign(session, { ...roster, id });
    });
  }
  async createSession(date: string, name?: string) {
    if (!this.view.online)
      throw new Error(
        'إنشاء حلقة جديدة يحتاج إلى اتصال. الحلقات المحملة متاحة دون إنترنت.',
      );
    const result = await this.request<Session>('/sessions/', {
      method: 'POST',
      body: JSON.stringify({ session_date: date, name: name || null }),
    });
    await this.mutate(data => {
      data.sessions.unshift(result);
    });
    await this.loadRoster(result.id);
    return result.id;
  }
  async transition(
    sessionId: number,
    action: 'confirm' | 'reopen',
    reason?: string,
  ) {
    if (!this.view.online)
      throw new Error('تأكيد الحلقة وإعادة فتحها يحتاجان إلى اتصال.');
    await this.sync();
    if (
      this.view.data.queue.some(p => p.values.session_id === sessionId) ||
      this.view.data.quranQueue?.some(p => p.values.session_id === sessionId)
    )
      throw new Error('زامن التغييرات وعالج التعارضات قبل تأكيد الحلقة.');
    const current = await this.request<Roster>(
      `/sessions/${sessionId}/attendance`,
    );
    await this.request(`/sessions/${sessionId}/${action}`, {
      method: 'POST',
      body: JSON.stringify({
        expected_version: current.version,
        ...(reason ? { reason } : {}),
      }),
    });
    await this.loadRoster(sessionId);
  }
  /**
   * Saves a new student on the device and sends it when a connection is
   * available. Resolves 'created' once the server has it, or 'queued' when it
   * is waiting for a connection. A server rejection is thrown so the form can
   * show it; the item is then removed and the draft stays for correction.
   */
  async createStudent(
    body: PendingStudent['body'],
  ): Promise<'created' | 'queued'> {
    const id = uid();
    await this.mutate(data => {
      data.studentQueue = [
        ...(data.studentQueue || []),
        {
          client_request_id: id,
          body,
          created_at: new Date().toISOString(),
        },
      ];
    });
    if (!this.view.online) return 'queued';
    try {
      await this.flushStudents();
    } catch {
      return 'queued';
    }
    const item = this.view.data.studentQueue?.find(
      p => p.client_request_id === id,
    );
    if (!item) return 'created';
    if (item.issue) {
      await this.discardStudent(id);
      throw new Error(item.issue);
    }
    return 'queued';
  }
  async discardStudent(id: string) {
    await this.mutate(data => {
      data.studentQueue = (data.studentQueue || []).filter(
        p => p.client_request_id !== id,
      );
    });
  }
  async retryStudent(id: string) {
    await this.mutate(data => {
      const item = data.studentQueue?.find(p => p.client_request_id === id);
      if (item) delete item.issue;
    });
    if (this.view.online) await this.flushStudents();
  }
  flushStudents(): Promise<void> {
    if (!this.studentFlight)
      this.studentFlight = this.sendStudents().finally(() => {
        this.studentFlight = null;
      });
    return this.studentFlight;
  }
  private async sendStudents() {
    // Re-read the queue each round so items added mid-flight are sent too.
    for (let round = 0; round < 100; round++) {
      if (this.closed || !this.view.online) return;
      const item = this.view.data.studentQueue?.find(p => !p.issue);
      if (!item) return;
      try {
        await this.request('/students', {
          method: 'POST',
          body: JSON.stringify({
            ...item.body,
            client_request_id: item.client_request_id,
          }),
        });
        await this.discardStudent(item.client_request_id);
      } catch (error) {
        const rejected =
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500 &&
          ![401, 408, 429].includes(error.status);
        if (!rejected) throw error;
        await this.mutate(data => {
          const pending = data.studentQueue?.find(
            p => p.client_request_id === item.client_request_id,
          );
          if (pending) pending.issue = errorMessage(error);
        });
      }
    }
  }
  autoSync(): Promise<void> {
    if (Date.now() < this.retryAfter) return Promise.resolve();
    return this.sync();
  }
  sync(): Promise<void> {
    if (this.flight) return this.flight;
    if (!this.view.online || this.closed) return Promise.resolve();
    this.flight = this.run()
      .catch(error => {
        if (!this.closed) {
          this.failures++;
          this.retryAfter =
            Date.now() +
            Math.min(300000, 1000 * 2 ** Math.min(this.failures, 9));
          this.view.error = errorMessage(error);
          this.notify();
        }
      })
      .finally(() => {
        this.flight = null;
        this.view.syncing = false;
        this.notify();
      });
    return this.flight;
  }
  private async run() {
    this.view.syncing = true;
    this.view.error = null;
    this.notify();
    const me = await this.request<User>('/auth/me');
    if (scopeSignature(this.view.data.user) !== scopeSignature(me)) {
      await this.mutate(data => {
        Object.assign(data, {
          ...emptyWorkspace(me),
          queue: data.queue.map(p => ({ ...p, issue: 'scope_changed' })),
          studentQueue: data.studentQueue,
          quranQueue: data.quranQueue?.map(p => ({
            ...p,
            issue: 'scope_changed',
          })),
        });
      });
    }
    if (can(me, 'students.manage')) await this.flushStudents();
    if (!this.view.data.bootstrapped) {
      const [bootstrap, sessions] = await Promise.all([
        this.request<Bootstrap>('/sync/v1/bootstrap?history_days=90'),
        this.request<Session[]>('/sessions/all'),
      ]);
      if (![1, 2].includes(bootstrap.schema_version))
        throw new Error('إصدار بيانات المزامنة غير مدعوم. حدّث التطبيق.');
      const ids = new Set(bootstrap.sessions.map(s => s.id));
      await this.mutate(data => {
        data.settings = { ...data.settings, ...bootstrap.tahfiz };
        data.sessions = sessions.filter(s => ids.has(s.id));
        data.attendance = Object.fromEntries(
          bootstrap.attendance.map(a => [
            attendanceKey(a.session_id, a.student_id),
            a,
          ]),
        );
        data.cursor = bootstrap.cursor;
        data.quranEntries = Object.fromEntries(
          (bootstrap.quran_progress || []).map(e => [
            quranKey(e.session_id, e.student_id, e.category),
            e,
          ]),
        );
        data.bootstrapped = true;
      });
    }
    if (!this.view.data.quranEntries) {
      const bootstrap = await this.request<Bootstrap>(
        '/sync/v1/bootstrap?history_days=90',
      );
      await this.mutate(data => {
        data.quranEntries = Object.fromEntries(
          (bootstrap.quran_progress || []).map(e => [
            quranKey(e.session_id, e.student_id, e.category),
            e,
          ]),
        );
      });
    }
    for (const session of this.view.data.sessions) {
      if (this.closed || !this.view.online) return;
      if (!this.view.data.rosters[session.id])
        await this.loadRoster(session.id);
    }
    // Freeze the exact mutation before sending. A lost response is retried with the same id.
    for (
      let round = 0;
      round < 20 && !this.closed && this.view.online;
      round++
    ) {
      const batch = nextBatch(this.view.data);
      if (!batch.length) break;
      await this.mutate(data => {
        batch.forEach(p => {
          const q = data.queue.find(x => x.mutation_id === p.mutation_id);
          if (q) q.attempted = true;
        });
      });
      const mutations: Mutation[] = batch.map(p => ({
        mutation_id: p.mutation_id,
        device_id: p.device_id,
        entity_type: p.entity_type,
        entity_key: p.entity_key,
        base_revision: p.base_revision,
        values: p.values,
        client_changed_at: p.client_changed_at,
      }));
      const response = await this.request<{ results: MutationResult[] }>(
        '/sync/v1/mutations',
        { method: 'POST', body: JSON.stringify({ mutations }) },
      );
      if (!response.results.length)
        throw new Error(
          'استجابة المزامنة غير مكتملة. لم تُحذف التغييرات المحلية.',
        );
      await this.mutate(data => applyResults(data, response.results));
    }
    for (
      let round = 0;
      round < 20 && !this.closed && this.view.online;
      round++
    ) {
      const batch = quranBatch(this.view.data.quranQueue || []);
      if (!batch.length) break;
      await this.mutate(data => {
        batch.forEach(q => {
          const pending = data.quranQueue?.find(
            p => p.mutation_id === q.mutation_id,
          );
          if (pending) pending.attempted = true;
        });
      });
      const response = await this.request<{
        results: Parameters<typeof applyQuranReceipt>[2][];
      }>('/sync/v1/mutations', {
        method: 'POST',
        body: JSON.stringify({
          mutations: batch.map(
            ({
              attempted: _attempted,
              issue: _issue,
              server: _server,
              ...mutation
            }) => mutation,
          ),
        }),
      });
      if (!response.results.length)
        throw new Error('استجابة المزامنة غير مكتملة. تغييرات القرآن محفوظة.');
      await this.mutate(data => {
        for (const receipt of response.results)
          data.quranQueue = applyQuranReceipt(
            data.quranQueue || [],
            data.quranEntries!,
            receipt,
          );
      });
    }
    const reload = new Set<number>();
    for (let page = 0; page < 100 && !this.closed; page++) {
      const feed = await this.request<{
        changes: Change[];
        next_cursor: number;
        has_more: boolean;
      }>(`/sync/v1/changes?cursor=${this.view.data.cursor}&limit=200`);
      if (feed.has_more && feed.next_cursor <= this.view.data.cursor)
        throw new Error('تعذر متابعة المزامنة. حاول مرة أخرى.');
      await this.mutate(data => {
        applyChanges(data, feed.changes).forEach(id => reload.add(id));
        data.cursor = feed.next_cursor;
      });
      if (!feed.has_more) break;
    }
    for (const id of reload) {
      if (this.closed || !this.view.online) return;
      if (this.view.data.sessions.some(s => s.id === id)) {
        try {
          await this.loadRoster(id);
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }
      }
    }
    const settings = can(me, 'settings.manage')
      ? await this.request<Settings>('/tahfiz/settings')
      : me.tahfiz;
    await this.mutate(data => {
      data.user = me;
      data.settings = { ...data.settings, ...settings };
      data.lastSync = new Date().toISOString();
    });
    if (!this.closed)
      await this.client.cacheUser?.({ ...me, tahfiz: this.view.data.settings });
    this.failures = 0;
    this.retryAfter = 0;
    // Summary refresh failures must not prevent attendance synchronization.
    try {
      const [summary, sessions] = await Promise.all([
        this.request<DashboardSummary>('/reports/dashboard-summary'),
        this.request<Session[]>('/sessions/upcoming'),
      ]);
      await this.mutate(data => {
        data.dashboard = {
          summary,
          sessions,
          updatedAt: new Date().toISOString(),
        };
      });
      this.view.dashboardError = undefined;
    } catch (error) {
      this.view.dashboardError = errorMessage(error);
    }
  }
}
