jest.mock('../src/offline/database', () => ({
  readWorkspace: jest.fn(),
  writeWorkspace: jest.fn(),
}));
jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: {},
  getGenericPassword: jest.fn(),
}));
import { OfflineEngine } from '../src/offline/engine';
import { readWorkspace, writeWorkspace } from '../src/offline/database';
import { ApiError } from '../src/api';
import type { Gateway, User } from '../src/types';
import type { WorkspaceData } from '../src/offline/state';

const user: User = {
  id: 1,
  username: 'admin',
  role: 'admin',
  tahfiz_id: 42,
  sheikh_id: null,
  tahfiz: { id: 42, name: 'Tahfiz', attendance_statuses: ['حاضر', 'غياب'] },
};
const stored = new Map<string, WorkspaceData>();
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
beforeEach(() => {
  stored.clear();
  (readWorkspace as jest.Mock).mockImplementation(async scope =>
    stored.has(scope) ? clone(stored.get(scope)) : null,
  );
  (writeWorkspace as jest.Mock).mockImplementation(async (scope, data) => {
    stored.set(scope, clone(data));
  });
});

/** A fake server that applies each client_request_id once, like the API. */
function server() {
  const created = new Map<string, number>();
  let failNext: Error | null = null;
  const request = jest.fn(async (path: string, options?: RequestInit) => {
    if (path === '/students' && options?.method === 'POST') {
      const body = JSON.parse(String(options.body));
      if (failNext) {
        const error = failNext;
        failNext = null;
        // A lost response still reaches the server.
        if (error.message === 'lost') created.set(body.client_request_id, 1);
        throw error;
      }
      if (!body.name) throw new ApiError('اسم الطالب مطلوب.', 422);
      if (!created.has(body.client_request_id))
        created.set(body.client_request_id, created.size + 1);
      return { id: created.get(body.client_request_id), name: body.name };
    }
    throw new Error(`offline in test: ${path}`);
  });
  const gateway = {
    demo: false,
    deviceId: 'device-1',
    accountKey: 'acct',
    request,
  } as unknown as Gateway;
  return {
    gateway,
    request,
    created,
    fail: (e: Error) => {
      failNext = e;
    },
  };
}

test('a student added offline waits on the device and is sent once online', async () => {
  const api = server();
  const engine = await OfflineEngine.open(api.gateway, user);
  engine.setOnline(false);
  await expect(engine.createStudent({ name: 'أحمد' })).resolves.toBe('queued');
  expect(engine.view.data.studentQueue).toHaveLength(1);
  expect(api.request).not.toHaveBeenCalled();
  // Survives an app restart.
  const reopened = await OfflineEngine.open(api.gateway, user);
  expect(reopened.view.data.studentQueue?.[0].body.name).toBe('أحمد');
  reopened.setOnline(false);
  (reopened as unknown as { view: { online: boolean } }).view.online = true;
  await reopened.flushStudents();
  expect(api.created.size).toBe(1);
  expect(reopened.view.data.studentQueue).toHaveLength(0);
});

test('online add creates the student immediately', async () => {
  const api = server();
  const engine = await OfflineEngine.open(api.gateway, user);
  await expect(engine.createStudent({ name: 'خالد' })).resolves.toBe('created');
  expect(engine.view.data.studentQueue).toHaveLength(0);
});

test('a lost response is retried with the same id and never duplicates', async () => {
  const api = server();
  const engine = await OfflineEngine.open(api.gateway, user);
  api.fail(new Error('lost'));
  await expect(engine.createStudent({ name: 'سعد' })).resolves.toBe('queued');
  await engine.flushStudents();
  expect(api.created.size).toBe(1);
  const ids = api.request.mock.calls.map(
    c => JSON.parse(String(c[1]!.body)).client_request_id,
  );
  expect(new Set(ids).size).toBe(1);
  expect(engine.view.data.studentQueue).toHaveLength(0);
});

test('a server rejection is shown to the form and not left in the queue', async () => {
  const api = server();
  const engine = await OfflineEngine.open(api.gateway, user);
  await expect(engine.createStudent({ name: '' })).rejects.toThrow(
    'اسم الطالب مطلوب.',
  );
  expect(engine.view.data.studentQueue).toHaveLength(0);
});

test('a rejection during background sync is kept for review without blocking others', async () => {
  const api = server();
  const engine = await OfflineEngine.open(api.gateway, user);
  engine.setOnline(false);
  await engine.createStudent({ name: '' });
  await engine.createStudent({ name: 'يوسف' });
  (engine as unknown as { view: { online: boolean } }).view.online = true;
  await engine.flushStudents();
  const queue = engine.view.data.studentQueue!;
  expect(queue).toHaveLength(1);
  expect(queue[0].issue).toBe('اسم الطالب مطلوب.');
  expect(api.created.size).toBe(1);
  await engine.discardStudent(queue[0].client_request_id);
  expect(engine.view.data.studentQueue).toHaveLength(0);
});
