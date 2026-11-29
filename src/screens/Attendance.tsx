import React, { useEffect, useMemo, useState } from 'react';
import { WeeklySchedules, WeeklyScheduleForm } from './SessionSchedules';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from 'react-native';
import type { OfflineEngine } from '../offline/engine';
import { attendanceKey, visibleRoster } from '../offline/state';
import { useEngine } from '../hooks';
import { errorMessage } from '../api';
import {
  can,
  dateLabel,
  financialMonth,
  localDate,
  monthRange,
  presentFor,
  statusesFor,
} from '../types';
import type { Roster, Student } from '../types';
import {
  Button,
  Card,
  Empty,
  Field,
  Heading,
  Icon,
  Notice,
  statusColors,
  Avatar,
  s,
  Select,
  Sheet,
  Txt,
  useTheme,
} from '../ui';

export function SessionsScreen({
  engine,
  onOpen,
  onManage,
  onRecords,
  onReports,
}: {
  engine: OfflineEngine;
  onOpen: (id: number) => void;
  onManage?: () => void;
  onRecords: () => void;
  onReports: () => void;
}) {
  const { data, online, syncing } = useEngine(engine);
  const t = useTheme();
  const [filter, setFilter] = useState('upcoming');
  const [month, setMonth] = useState('');
  const [create, setCreate] = useState(false);
  const [weekly, setWeekly] = useState(false);
  const [date, setDate] = useState(localDate());
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const monthly = data.sessions.filter(
    session =>
      !month ||
      (session.date >= monthRange(month, data.settings.month_start_day).start &&
        session.date <= monthRange(month, data.settings.month_start_day).end),
  );
  const rows = monthly
    .filter(s => !s.archived_at)
    .filter(
      session =>
        filter === 'all' ||
        (filter === 'past' ? session.is_confirmed : !session.is_confirmed),
    )
    .sort((a, b) =>
      filter === 'upcoming'
        ? a.date.localeCompare(b.date) || a.id - b.id
        : b.date.localeCompare(a.date) || b.id - a.id,
    );
  const months = [
    ...new Set([
      financialMonth(data.settings.month_start_day),
      ...data.sessions.map(session =>
        financialMonth(
          data.settings.month_start_day,
          new Date(`${session.date}T12:00:00`),
        ),
      ),
    ]),
  ]
    .sort()
    .reverse();
  const add = async () => {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      localDate(new Date(`${date}T12:00:00`)) !== date
    ) {
      setError('أدخل تاريخاً صالحاً بصيغة YYYY-MM-DD.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const id = await engine.createSession(date, name);
      setCreate(false);
      onOpen(id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <FlatList
      data={rows}
      keyExtractor={session => String(session.id)}
      contentContainerStyle={s.page}
      refreshControl={
        <RefreshControl
          refreshing={syncing}
          onRefresh={() => {
            void engine.sync();
          }}
          tintColor={t.cyan}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: 16 }}>
          <Heading
            title="الحلقات"
            action={
              can(data.user, 'halaqat.manage') ? (
                <Button
                  small
                  title="إضافة حلقة"
                  icon="plus"
                  disabled={!online}
                  onPress={() =>
                    data.settings.multiple_sessions_per_day_enabled && onManage
                      ? onManage()
                      : setCreate(true)
                  }
                  testID="create-session"
                />
              ) : undefined
            }
          />
          {can(data.user, 'halaqat.manage') && (
            <WeeklySchedules engine={engine} />
          )}
          <View style={[s.row, { flexWrap: 'wrap' }]}>
            <Button
              small
              secondary
              title="سجل الحضور"
              icon="attendance"
              onPress={onRecords}
              testID="sessions-records"
            />
            <Button
              small
              secondary
              title="التقارير"
              onPress={onReports}
              testID="sessions-reports"
            />
            {can(data.user, 'halaqat.manage') && onManage && (
              <Button
                small
                secondary
                title="إدارة الحلقات"
                onPress={onManage}
                testID="sessions-manage"
              />
            )}
          </View>
          <Select
            label="تصفية حسب الشهر"
            value={month}
            options={[
              { value: '', label: 'كل الأشهر' },
              ...months.map(m => ({
                value: m,
                label: new Date(`${m}-15T12:00:00`).toLocaleDateString(
                  'ar-EG',
                  { month: 'long', year: 'numeric' },
                ),
              })),
            ]}
            onChange={setMonth}
          />
          <View
            style={[
              s.row,
              {
                gap: 6,
                padding: 4,
                backgroundColor: t.active,
                borderRadius: 12,
              },
            ]}
          >
            {[
              ['upcoming', 'غير مؤكدة'],
              ['past', 'مؤكدة'],
              ['all', 'الكل'],
            ].map(([key, label]) => (
              <Pressable
                key={key}
                onPress={() => setFilter(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: filter === key }}
                testID={`sessions-${key}`}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  borderRadius: 9,
                  backgroundColor: key === filter ? '#0891b2' : t.card,
                }}
              >
                <Txt
                  bold
                  style={{
                    textAlign: 'center',
                    fontSize: 12,
                    color: key === filter ? '#fff' : t.muted,
                  }}
                >
                  {label} ·{' '}
                  {
                    monthly.filter(
                      v =>
                        key === 'all' ||
                        (key === 'past' ? v.is_confirmed : !v.is_confirmed),
                    ).length
                  }
                </Txt>
              </Pressable>
            ))}
          </View>
          {!online && (
            <Notice message="يمكنك تسجيل الحضور في الحلقات المحملة دون إنترنت. إنشاء حلقات جديدة يحتاج إلى اتصال." />
          )}
          <Sheet
            visible={create}
            title="إضافة حلقة جديدة"
            onClose={() => {
              if (!busy) setCreate(false);
            }}
          >
            <View style={s.row}>
              <Button
                title="مرة واحدة"
                secondary={weekly}
                onPress={() => setWeekly(false)}
              />
              <Button
                title="تكرار أسبوعي"
                secondary={!weekly}
                onPress={() => setWeekly(true)}
              />
            </View>
            {weekly ? (
              <WeeklyScheduleForm
                engine={engine}
                onSaved={() => setCreate(false)}
              />
            ) : (
              <>
                <Field
                  label="تاريخ الحلقة"
                  value={date}
                  onChangeText={setDate}
                  placeholder="YYYY-MM-DD"
                  keyboardType="numbers-and-punctuation"
                  testID="session-date"
                />
                {data.settings.multiple_sessions_per_day_enabled && (
                  <Select
                    label="اسم الحلقة"
                    value={name}
                    options={[
                      { value: '', label: 'بدون اسم' },
                      ...(data.settings.session_name_options || []).map(n => ({
                        value: n,
                        label: n,
                      })),
                    ]}
                    onChange={setName}
                  />
                )}
                {error ? <Notice message={error} error /> : null}
                <Button
                  title="إنشاء الحلقة"
                  onPress={() => {
                    void add();
                  }}
                  busy={busy}
                />
              </>
            )}
          </Sheet>
        </View>
      }
      renderItem={({ item }) => (
        <Pressable
          testID={`session-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={`حلقة ${dateLabel(item.date)} ${item.name || ''}`}
          onPress={() => onOpen(item.id)}
        >
          <Card style={{ paddingVertical: 12, gap: 6 }}>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Txt bold style={{ fontSize: 16 }} numberOfLines={1}>
                  {item.name || 'حلقة'}
                </Txt>
                <Txt muted style={{ fontSize: 12 }}>
                  {dateLabel(item.date)}
                </Txt>
              </View>
              <Txt
                style={[
                  s.pill,
                  { minWidth: 90, textAlign: 'center', flexShrink: 0 },
                  {
                    backgroundColor: item.is_confirmed ? '#dcfce7' : '#fef3c7',
                    color: item.is_confirmed ? '#15803d' : '#a16207',
                  },
                ]}
              >
                {item.is_confirmed ? 'مؤكدة' : 'قيد الانتظار'}
              </Txt>
              <Icon name="forward" size={18} color={t.muted} />
            </View>
            <Txt muted style={{ fontSize: 11 }}>
              {item.student_count ??
                data.rosters[item.id]?.sheikh_groups.flatMap(g => g.students)
                  .length ??
                '—'}{' '}
              طالب
              {item.circle_name && item.circle_name !== data.settings.name
                ? ` · ${item.circle_name}`
                : ''}{' '}
              ·{' '}
              <Txt style={{ fontSize: 11, color: t.cyan }}>
                {data.rosters[item.id] ? 'متاحة دون إنترنت' : 'بانتظار التحميل'}
              </Txt>
            </Txt>
          </Card>
        </Pressable>
      )}
      ListEmptyComponent={
        <Empty
          title={
            data.bootstrapped
              ? 'لا توجد حلقات'
              : syncing
              ? 'جاري تحميل الحلقات'
              : 'لم تُحمّل بيانات هذا التحفيظ بعد'
          }
          detail={
            !data.bootstrapped
              ? 'اتصل بالإنترنت مرة واحدة لتحميل الحلقات والطلاب على جهازك.'
              : 'اختر تصفية أخرى أو أضف حلقة جديدة.'
          }
          retry={() => {
            void engine.sync();
          }}
        />
      }
      ListFooterComponent={
        data.bootstrapped ? (
          <Txt muted style={{ fontSize: 11, textAlign: 'center' }}>
            الحلقات المفتوحة وسجل آخر ٩٠ يوماً محفوظة على الجهاز.
          </Txt>
        ) : undefined
      }
    />
  );
}

function StudentCard({
  student,
  roster,
  engine,
  disabled,
  onError,
  onProfile,
}: {
  student: Student;
  roster: Roster;
  engine: OfflineEngine;
  disabled: boolean;
  onError: (message: string) => void;
  onProfile?: (id: number) => void;
}) {
  const { data } = useEngine(engine);
  const t = useTheme();
  const [notes, setNotes] = useState(student.notes || '');
  const [focused, setFocused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!focused) setNotes(student.notes || '');
  }, [student.notes, focused]);
  const states = statusesFor(data.settings);
  const pending = data.queue.filter(
    q => q.entity_key === attendanceKey(roster.session_id, student.id),
  );
  const issue = pending.some(p => p.issue);
  const sheikhSelection =
    data.settings.attendance_sheikh_selection_enabled !== false;
  const hasNote = !!(student.notes || notes).trim();
  // Notes stay visible once written; otherwise they open on demand.
  const showDetails = expanded || hasNote || focused;
  const update = (patch: Partial<Student>) => {
    void engine
      .editStudent(roster.session_id, student.id, patch)
      .catch(e => onError(errorMessage(e)));
  };
  return (
    <View
      style={{
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
        borderBottomWidth: 1,
        borderBottomColor: t.border,
      }}
    >
      <View style={s.row}>
        <Avatar
          name={student.name}
          uri={
            student.profile_pic
              ? engine.client.resolveMedia?.(student.profile_pic) ||
                student.profile_pic
              : null
          }
        />
        <Pressable
          accessibilityRole="button"
          style={{ flex: 1 }}
          disabled={!onProfile}
          onPress={() => onProfile?.(student.id)}
        >
          <Txt bold numberOfLines={1}>
            {student.name}
          </Txt>
          {pending.length > 0 && (
            <Txt style={{ fontSize: 10, color: issue ? '#be123c' : '#b45309' }}>
              {issue ? 'يحتاج مراجعة' : 'بانتظار المزامنة'}
            </Txt>
          )}
        </Pressable>
        <Pressable
          testID={`note-toggle-${student.id}`}
          accessibilityRole="button"
          accessibilityLabel={
            showDetails
              ? `إخفاء ملاحظات ${student.name}`
              : `ملاحظة${sheikhSelection ? ' أو تغيير الشيخ' : ''} لـ ${
                  student.name
                }`
          }
          accessibilityState={{ expanded: showDetails }}
          disabled={hasNote}
          onPress={() => setExpanded(v => !v)}
          style={{
            minHeight: 36,
            paddingHorizontal: 10,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: hasNote ? t.cyan : t.border,
            backgroundColor: hasNote ? t.pale : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt style={{ fontSize: 11, color: hasNote ? t.cyan : t.muted }}>
            {hasNote ? 'ملاحظة ✓' : showDetails ? 'إخفاء' : '+ ملاحظة'}
          </Txt>
        </Pressable>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={`حالة حضور ${student.name}`}
        style={{
          flexDirection: 'row-reverse',
          flexWrap: 'wrap',
          gap: 6,
          opacity: disabled ? 0.6 : 1,
        }}
      >
        {states.map(status => {
          const selected = status === student.status;
          const color = statusColors(
            data.settings.attendance_status_colors?.[status],
            t,
          );
          return (
            <Pressable
              key={status}
              testID={`status-${student.id}-${status}`}
              accessibilityRole="radio"
              accessibilityLabel={`${student.name}: ${status}`}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => {
                if (!selected) update({ status });
              }}
              style={({ pressed }) => ({
                flexGrow: 1,
                minHeight: 40,
                minWidth: 64,
                paddingHorizontal: 10,
                borderRadius: 12,
                borderWidth: selected ? 2 : 1,
                borderColor: selected ? color.text : t.border,
                backgroundColor: selected ? color.bg : t.field,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Txt
                bold={selected}
                numberOfLines={1}
                style={{ fontSize: 13, color: selected ? color.text : t.muted }}
              >
                {status}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {showDetails && sheikhSelection && (
        <Select
          label="الشيخ"
          value={String(student.sheikh_id ?? '')}
          disabled={disabled}
          options={[
            { value: '', label: 'بدون شيخ' },
            ...roster.circle_sheikhs.map(v => ({
              value: String(v.id),
              label: v.name,
            })),
          ]}
          onChange={v => update({ sheikh_id: v ? Number(v) : null })}
        />
      )}
      {showDetails && (
        <Field
          testID={`notes-${student.id}`}
          accessibilityLabel={`ملاحظات ${student.name}`}
          value={notes}
          editable={!disabled}
          placeholder="ملاحظات..."
          autoFocus={expanded && !hasNote}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChangeText={value => {
            setNotes(value);
            update({ notes: value });
          }}
        />
      )}
    </View>
  );
}

export function AttendanceScreen({
  engine,
  id,
  onBack,
  onProfile,
  onQuran,
  onReview,
}: {
  engine: OfflineEngine;
  id: number;
  onBack: () => void;
  onProfile?: (id: number) => void;
  onQuran?: () => void;
  onReview?: () => void;
}) {
  const { data, online, syncing } = useEngine(engine);
  const t = useTheme();
  const roster = useMemo(() => visibleRoster(data, id), [data, id]);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const perform = async (action: 'confirm' | 'reopen') => {
    setBusy(true);
    setError('');
    try {
      await engine.transition(
        id,
        action,
        action === 'reopen' ? 'إعادة فتح الحلقة للتعديل' : undefined,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (!roster)
    return (
      <ScrollView contentContainerStyle={s.page}>
        <Button secondary title="الحلقات" icon="back" onPress={onBack} />
        <Empty
          title="الحلقة غير محملة على الجهاز"
          detail="اتصل بالإنترنت وحمّل الحلقة لتسجيل الحضور دون اتصال."
          retry={() => {
            void engine.loadRoster(id).catch(e => setError(errorMessage(e)));
          }}
        />
        {error && <Notice message={error} error />}
      </ScrollView>
    );
  const students = roster.sheikh_groups.flatMap(g => g.students);
  const pending = data.queue.filter(q => q.values.session_id === id);
  const blocked = pending.filter(q => q.issue).length;
  const disabled =
    roster.is_confirmed || !can(data.user, 'halaqat.record') || busy;
  const visibleGroups = roster.sheikh_groups
    .map(g => ({
      ...g,
      students: g.students.filter(v => v.name.includes(query.trim())),
    }))
    .filter(g => g.students.length);
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.page}
      refreshControl={
        <RefreshControl
          refreshing={syncing}
          onRefresh={() => {
            void engine.sync();
          }}
          tintColor={t.cyan}
        />
      }
    >
      <Pressable accessibilityRole="button" onPress={onBack} style={s.row}>
        <Icon name="back" size={17} />
        <Txt style={{ color: t.cyan }}>الحلقات</Txt>
      </Pressable>
      <Heading
        title="تسجيل الحضور"
        detail={`${roster.name ? `${roster.name} · ` : ''}${dateLabel(
          roster.date,
        )}`}
      />
      {onQuran && data.settings.progress_tracking_enabled && (
        <Button
          secondary
          title="تسجيل الحفظ والمراجعة"
          onPress={onQuran}
          testID="session-quran"
        />
      )}
      {blocked > 0 && (
        <Card>
          <Txt bold style={{ color: '#be123c' }}>
            توقفت المزامنة لأن {blocked} تعديل يحتاج مراجعة.
          </Txt>
          <Txt muted>
            لن تُرسل التعديلات التالية لهذا الطالب ولن يمكن تأكيد الحلقة حتى
            تختار النسخة التي تريد حفظها.
          </Txt>
          <Button
            secondary
            title="مراجعة سبب إيقاف المزامنة"
            onPress={() => onReview?.()}
            testID="review-blocked-attendance"
          />
        </Card>
      )}
      {pending.length > 0 && !blocked && (
        <Txt muted style={{ fontSize: 12 }}>
          يمكن تأكيد الحلقة بعد اكتمال مزامنة تغييرات الحضور.
        </Txt>
      )}
      <View style={s.row}>
        <Button
          title={
            blocked
              ? `مراجعة التعديلات (${blocked})`
              : pending.length
              ? `مزامنة التغييرات (${pending.length})`
              : 'مزامنة'
          }
          icon="sync"
          onPress={() => {
            if (blocked && onReview) onReview();
            else
              void engine.sync().then(() => {
                if (
                  engine.view.data.queue.some(
                    q => q.values.session_id === id && q.issue,
                  )
                )
                  onReview?.();
              });
          }}
          busy={syncing}
          disabled={(!online && !blocked) || busy}
          style={{ flex: 1 }}
        />
        {can(data.user, 'halaqat.manage') && (
          <Button
            secondary
            title={roster.is_confirmed ? 'إعادة فتح الحلقة' : 'تأكيد الحلقة'}
            disabled={!online || busy || pending.length > 0}
            busy={busy}
            style={{ flex: 1 }}
            onPress={() =>
              roster.is_confirmed
                ? void perform('reopen')
                : Alert.alert(
                    'تأكيد الحلقة',
                    'سيُقفل الحضور بعد التأكيد. هل تريد المتابعة؟',
                    [
                      { text: 'إلغاء', style: 'cancel' },
                      {
                        text: 'تأكيد',
                        onPress: () => {
                          void perform('confirm');
                        },
                      },
                    ],
                  )
            }
          />
        )}
      </View>
      <Txt
        accessibilityLiveRegion="polite"
        style={{
          fontSize: 12,
          textAlign: 'center',
          color: pending.length ? '#b45309' : '#059669',
        }}
      >
        {pending.length
          ? 'محفوظة على الجهاز · بانتظار المزامنة'
          : 'تم حفظ جميع التغييرات'}
      </Txt>
      {roster.is_confirmed && (
        <Notice message="تم تأكيد هذه الحلقة. الحضور مقفل حتى يعيد المدير فتحها." />
      )}
      {error ? <Notice message={error} error /> : null}
      <View style={[s.row, { flexWrap: 'wrap', gap: 10 }]}>
        {statusesFor(data.settings).map(status => {
          const color = statusColors(
            data.settings.attendance_status_colors?.[status],
            t,
          );
          return (
            <View
              key={status}
              style={{
                width: '48%',
                borderWidth: 1,
                borderRadius: 9,
                borderColor: color.border,
                backgroundColor: color.bg,
                padding: 10,
              }}
            >
              <Txt
                bold
                style={{ fontSize: 22, textAlign: 'center', color: color.text }}
              >
                {students.filter(st => st.status === status).length}
              </Txt>
              <Txt
                style={{ fontSize: 12, color: color.text, textAlign: 'center' }}
              >
                {status}
              </Txt>
            </View>
          );
        })}
      </View>
      <Field
        placeholder="بحث عن طالب..."
        accessibilityLabel="بحث عن طالب"
        testID="student-search"
        value={query}
        onChangeText={setQuery}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          setCollapsed(
            collapsed.length ? [] : roster.sheikh_groups.map(g => g.sheikh.id),
          )
        }
      >
        <Txt style={{ color: t.cyan, fontSize: 12 }}>
          {collapsed.length ? 'فتح الكل' : 'طي الكل'}
        </Txt>
      </Pressable>
      {visibleGroups.map(group => (
        <Card key={group.sheikh.id} style={{ padding: 0, overflow: 'hidden' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              expanded: !collapsed.includes(group.sheikh.id),
            }}
            onPress={() =>
              setCollapsed(current =>
                current.includes(group.sheikh.id)
                  ? current.filter(v => v !== group.sheikh.id)
                  : [...current, group.sheikh.id],
              )
            }
            style={[s.row, { backgroundColor: t.pale, padding: 14 }]}
          >
            <View style={{ flex: 1 }}>
              <Txt bold>{group.sheikh.name}</Txt>
              <Txt muted style={{ fontSize: 11 }}>
                {group.students.length} طالب ·{' '}
                {
                  group.students.filter(
                    v => v.status === presentFor(data.settings),
                  ).length
                }{' '}
                حاضر
              </Txt>
            </View>
            <Icon name="down" size={18} />
          </Pressable>
          {!collapsed.includes(group.sheikh.id) && (
            <View>
              {!disabled && (
                <View style={{ paddingHorizontal: 12 }}>
                  <Button
                    small
                    secondary
                    title="تحديد الجميع حاضر"
                    onPress={() =>
                      Alert.alert(
                        'تحديد الجميع حاضر',
                        `سيتم تحديث ${group.students.length} طالب في القائمة المعروضة.`,
                        [
                          { text: 'إلغاء', style: 'cancel' },
                          {
                            text: 'تحديث',
                            onPress: () => {
                              void engine
                                .edit(
                                  id,
                                  group.students.map(st => ({
                                    student_id: st.id,
                                    status: presentFor(data.settings),
                                    notes: st.notes || null,
                                    sheikh_id: st.sheikh_id,
                                  })),
                                )
                                .catch(e => setError(errorMessage(e)));
                            },
                          },
                        ],
                      )
                    }
                  />
                </View>
              )}
              {group.students.map(student => (
                <StudentCard
                  key={student.id}
                  student={student}
                  roster={roster}
                  engine={engine}
                  disabled={disabled}
                  onError={setError}
                  onProfile={onProfile}
                />
              ))}
            </View>
          )}
        </Card>
      ))}
      {!visibleGroups.length && (
        <Empty
          title="لا يوجد طلاب مطابقون"
          detail={
            students.length
              ? 'جرّب البحث باسم آخر.'
              : 'لا يوجد طلاب مسندون لهذه الحلقة.'
          }
        />
      )}
    </ScrollView>
  );
}

export function RecordsScreen({
  engine,
  onOpen,
  onBack,
  onFilters,
  onWarnings,
}: {
  engine: OfflineEngine;
  onOpen: (id: number) => void;
  onBack: () => void;
  onFilters: () => void;
  onWarnings: () => void;
}) {
  const { data } = useEngine(engine);
  const t = useTheme();
  const [month, setMonth] = useState(
    financialMonth(data.settings.month_start_day),
  );
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [weekPage, setWeekPage] = useState(0);
  const [query, setQuery] = useState('');
  const [sheikh, setSheikh] = useState('');
  const start = new Date();
  start.setDate(
    start.getDate() -
      ((start.getDay() - (data.settings.week_start_day ?? 6) + 7) % 7) -
      weekPage * 7,
  );
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const range =
    mode === 'month'
      ? monthRange(month, data.settings.month_start_day)
      : { start: localDate(start), end: localDate(end) };
  const sessions = data.sessions
    .filter(
      v =>
        v.date >= range.start &&
        ((mode === 'week' && weekPage === 0) || v.date <= range.end),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const people = new Map<number, Student>();
  const teachers = new Map<number, string>();
  Object.values(data.rosters).forEach(r =>
    r.circle_sheikhs.forEach(sh => teachers.set(sh.id, sh.name)),
  );
  sessions.forEach(session =>
    visibleRoster(data, session.id)?.sheikh_groups.forEach(group =>
      group.students.forEach(student => people.set(student.id, student)),
    ),
  );
  const students = [...people.values()].filter(
    st =>
      st.name.includes(query.trim()) &&
      (!sheikh || String(st.sheikh_id) === sheikh),
  );
  const changeMonth = (delta: number) => {
    const d = new Date(`${month}-15T12:00:00`);
    d.setMonth(d.getMonth() + delta);
    setMonth(localDate(d).slice(0, 7));
  };
  return (
    <ScrollView
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
    >
      <Heading
        title="سجل الحضور"
        detail="متابعة حضور الطلاب حسب الشهر والشيخ"
        action={
          <Button
            small
            secondary
            title="الحلقات"
            icon="back"
            onPress={onBack}
          />
        }
      />
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <Button
          small
          secondary
          title="تصفية متقدمة"
          onPress={onFilters}
          testID="records-filters"
        />
        {can(data.user, 'students.manage') && (
          <Button
            small
            secondary
            title="الإنذارات"
            onPress={onWarnings}
            testID="records-warnings"
          />
        )}
      </View>
      <Card>
        <Field
          placeholder="بحث عن طالب..."
          accessibilityLabel="البحث في سجل الحضور"
          value={query}
          onChangeText={setQuery}
        />
        <Select
          label="الشيخ"
          value={sheikh}
          onChange={setSheikh}
          options={[
            { value: '', label: 'جميع الشيوخ' },
            ...[...teachers].map(([id, name]) => ({
              value: String(id),
              label: name,
            })),
          ]}
        />
      </Card>
      <Card>
        <View style={s.row}>
          <Button
            title="عرض أسبوعي"
            secondary={mode !== 'week'}
            style={{ flex: 1 }}
            onPress={() => setMode('week')}
          />
          <Button
            title="عرض شهري"
            secondary={mode !== 'month'}
            style={{ flex: 1 }}
            onPress={() => setMode('month')}
          />
        </View>
        <View style={s.row}>
          <Button
            secondary
            small
            title={mode === 'week' ? 'أسبوع أقدم' : 'السابق'}
            onPress={() =>
              mode === 'week' ? setWeekPage(p => p + 1) : changeMonth(-1)
            }
          />
          <Txt bold style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>
            {mode === 'week'
              ? weekPage === 0
                ? 'الأسبوع الحالي'
                : `قبل ${weekPage} أسبوع`
              : new Date(`${month}-15T12:00:00`).toLocaleDateString('ar-EG', {
                  month: 'long',
                  year: 'numeric',
                })}
          </Txt>
          <Button
            secondary
            small
            title={mode === 'week' ? 'أسبوع أحدث' : 'التالي'}
            disabled={mode === 'week' && weekPage === 0}
            onPress={() =>
              mode === 'week'
                ? setWeekPage(p => Math.max(0, p - 1))
                : changeMonth(1)
            }
          />
        </View>
        <Txt muted style={{ fontSize: 11, textAlign: 'center' }}>
          {dateLabel(range.start)} — {dateLabel(range.end)}
        </Txt>
      </Card>
      <View style={s.row}>
        <Txt bold style={{ flex: 1 }}>
          الحضور · {students.length} طالب
        </Txt>
        <Txt muted style={{ fontSize: 12 }}>
          {sessions.length} حلقة
        </Txt>
      </View>
      {!sessions.length ? (
        <Empty title="لا توجد حلقات في هذه الفترة" />
      ) : !students.length ? (
        <Empty title="لا يوجد طلاب مطابقون" />
      ) : (
        students.map(student => {
          const records = sessions
            .map(session => ({
              session,
              student: visibleRoster(data, session.id)
                ?.sheikh_groups.flatMap(g => g.students)
                .find(st => st.id === student.id),
            }))
            .filter(
              row =>
                row.student &&
                (row.student.attendance_id !== null ||
                  data.queue.some(
                    q =>
                      q.entity_key ===
                      attendanceKey(row.session.id, student.id),
                  )),
            );
          return (
            <Card
              key={student.id}
              style={{ padding: 0, gap: 0, overflow: 'hidden' }}
            >
              <View
                style={[
                  s.row,
                  { padding: 14, borderBottomWidth: 1, borderColor: t.border },
                ]}
              >
                <Avatar
                  name={student.name}
                  uri={
                    student.profile_pic
                      ? engine.client.resolveMedia?.(student.profile_pic) ||
                        student.profile_pic
                      : null
                  }
                />
                <View style={{ flex: 1 }}>
                  <Txt bold>{student.name}</Txt>
                  <Txt muted style={{ fontSize: 11 }}>
                    {teachers.get(student.sheikh_id || 0) || 'بدون شيخ'}
                  </Txt>
                </View>
              </View>
              {records.length ? (
                records.map(({ session, student: st }) => {
                  const color = statusColors(
                    data.settings.attendance_status_colors?.[st!.status],
                    t,
                  );
                  return (
                    <Pressable
                      key={session.id}
                      accessibilityRole="button"
                      accessibilityLabel={`فتح حلقة ${dateLabel(session.date)}`}
                      onPress={() => onOpen(session.id)}
                      style={[
                        s.row,
                        {
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          borderBottomWidth: 1,
                          borderColor: t.border,
                        },
                      ]}
                    >
                      <Txt muted style={{ fontSize: 11, flex: 1 }}>
                        {session.name ? `${session.name} · ` : ''}
                        {dateLabel(session.date)}
                      </Txt>
                      <Txt
                        numberOfLines={1}
                        style={[
                          s.pill,
                          {
                            color: color.text,
                            backgroundColor: color.bg,
                            borderColor: color.border,
                            borderWidth: 1,
                            minWidth: 76,
                            textAlign: 'center',
                          },
                        ]}
                      >
                        {st!.status}
                      </Txt>
                    </Pressable>
                  );
                })
              ) : (
                <Txt muted style={{ fontSize: 12, padding: 14 }}>
                  لم يُسجّل حضور في هذه الفترة بعد.
                </Txt>
              )}
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}
