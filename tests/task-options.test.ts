import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const { outbox } = await import('../server/lib/mail.js');

async function call(method: string, path: string, body?: unknown, cookie = '') {
  const res = await app.request(path, {
    method,
    headers: { cookie, 'x-forwarded-for': '10.2.0.' + Math.floor(Math.random() * 200), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie') ?? '';
  const session = /pos_session=([^;]+)/.exec(set)?.[1];
  return { status: res.status, data: (await res.json().catch(() => null)) as any, cookie: session ? `pos_session=${session}` : '' };
}
async function signUp(email: string) {
  await call('POST', '/api/auth/email/start', { email });
  const code = /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === email)!.text)![1];
  return (await call('POST', '/api/auth/email/verify', { email, code })).cookie;
}

const LIST = [
  { id: 'pending', label: 'Pending', color: '#8A8F98', done: false },
  { id: 'waiting', label: 'Waiting', color: '#C08A1E', done: false },
  { id: 'complete', label: 'Complete', color: '#2F7D32', done: true },
];

test('statuses and done move together, and the options save with limits', async () => {
  await signUp('owner@example.com');
  const me = await signUp('status@example.com');
  const s0 = (await call('GET', '/api/settings', undefined, me)).data;
  assert.equal(s0.taskOptions.statuses, false);
  assert.equal(s0.taskOptions.statusList.length, 3);

  const opts = { subtasks: true, priority: true, repeat: true, statuses: true, statusList: LIST, newTaskDate: 'today' };
  assert.equal((await call('PATCH', '/api/settings', { tasks: opts }, me)).status, 200);

  // Limits: 20 characters, 10 labels, and at least one done and one open.
  assert.equal((await call('PATCH', '/api/settings', { tasks: { ...opts, statusList: [{ ...LIST[0], label: 'x'.repeat(21) }, LIST[2]] } }, me)).status, 400);
  const eleven = Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, label: `S${i}`, color: '#8A8F98', done: i === 10 }));
  assert.equal((await call('PATCH', '/api/settings', { tasks: { ...opts, statusList: eleven } }, me)).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { tasks: { ...opts, statusList: [LIST[0], LIST[1]] } }, me)).status, 400);

  // A new task starts at the first open status.
  const t = (await call('POST', '/api/tasks', { title: 'Send the bid' }, me)).data;
  assert.equal(t.stage, 'pending');

  // A done status checks it off; an open one reopens it.
  let r = (await call('PATCH', `/api/tasks/${t.id}`, { stage: 'complete' }, me)).data;
  assert.equal(r.status, 'done');
  r = (await call('PATCH', `/api/tasks/${t.id}`, { stage: 'waiting' }, me)).data;
  assert.equal(r.status, 'open');
  assert.equal(r.stage, 'waiting');

  // Checking it off sets the done status; reopening goes back to the first open one.
  r = (await call('PATCH', `/api/tasks/${t.id}`, { status: 'done' }, me)).data;
  assert.equal(r.stage, 'complete');
  r = (await call('PATCH', `/api/tasks/${t.id}`, { status: 'open' }, me)).data;
  assert.equal(r.stage, 'pending');

  // New tasks with no date land on today when that's the choice (captured ones too).
  const c = (await call('POST', '/api/capture', { kind: 'task', text: 'Call the vendor' }, me)).data;
  assert.ok(c.task.dueDate);
});

