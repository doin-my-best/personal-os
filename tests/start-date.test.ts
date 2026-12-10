import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

test('a task with a head start shows on Today from its start until it is due', async () => {
  const id = crypto.randomUUID();
  await call('POST', '/api/tasks', { id, title: 'Draft the proposal', area: 'work', dueDate: '2026-12-18', startDate: '2026-12-12' });
  const ids = async (d: string) => (await call('GET', `/api/today?date=${d}`)).data.items.map((t: { id: string }) => t.id);
  assert.ok(!(await ids('2026-12-11')).includes(id), 'not before it starts');
  assert.ok((await ids('2026-12-12')).includes(id), 'on the start day');
  assert.ok((await ids('2026-12-15')).includes(id), 'in between');
  assert.ok((await ids('2026-12-18')).includes(id), 'on the due day');
});

test('a start on or after the due date is dropped, and clearing the due date clears the start', async () => {
  const id = crypto.randomUUID();
  const made = await call('POST', '/api/tasks', { id, title: 'Odd one', area: 'work', dueDate: '2026-12-18', startDate: '2026-12-20' });
  assert.equal(made.data.startDate, null);
  const ok = await call('PATCH', `/api/tasks/${id}`, { startDate: '2026-12-16' });
  assert.equal(ok.data.startDate, '2026-12-16');
  const cleared = await call('PATCH', `/api/tasks/${id}`, { dueDate: null });
  assert.equal(cleared.data.startDate, null);
});

test('a repeating task keeps the same head start when it rolls forward', async () => {
  const id = crypto.randomUUID();
  await call('POST', '/api/tasks', { id, title: 'Monthly report', area: 'work', dueDate: '2026-12-20', startDate: '2026-12-17', recurrence: 'monthly' });
  const r = await call('PATCH', `/api/tasks/${id}?date=2026-12-20`, { status: 'done' });
  assert.equal(r.data.dueDate, '2027-01-20');
  assert.equal(r.data.startDate, '2027-01-17');
});
