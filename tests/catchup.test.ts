import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');

const D = '2026-12-10';

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const make = async (title: string, dueDate: string | null, extra: Record<string, unknown> = {}) =>
  (await call('POST', `/api/tasks?date=${D}`, { title, dueDate, area: 'home', ...extra })).data;
const get = async (id: string) => (await call('GET', `/api/tasks/${id}`)).data.task;
const deck = async () => (await call('GET', `/api/catchup?date=${D}`)).data.map((t: any) => t.title).filter((t: string) => t.startsWith('CU '));

test('carried-over actions leave Today and wait in catch up, oldest first', async () => {
  await make('CU newer', '2026-12-08');
  await make('CU older', '2026-12-01');
  await make('CU today', D);
  await make('CU later', '2026-12-20');
  const done = await make('CU finished', '2026-12-02');
  await call('PATCH', `/api/tasks/${done.id}?date=${D}`, { status: 'done' });

  assert.deepEqual(await deck(), ['CU older', 'CU newer']);
  const today = (await call('GET', `/api/today?date=${D}`)).data;
  const titles = today.items.map((i: any) => i.title);
  assert.ok(titles.includes('CU today'));
  assert.ok(!titles.includes('CU older') && !titles.includes('CU newer'));
  assert.ok(today.counts.catchup >= 2);
  assert.equal((await call('GET', `/api/counts?date=${D}`)).data.catchup, today.counts.catchup);
  const card = (await call('GET', `/api/catchup?date=${D}`)).data.find((t: any) => t.title === 'CU older');
  assert.equal(card.area, 'home');
});

test('each card goes to today, later, someday, or never, and undo restores it', async () => {
  const a = await make('CU a', '2026-12-03');
  const b = await make('CU b', '2026-12-03');
  const c = await make('CU c', '2026-12-03');
  const n = await make('CU n', '2026-12-03');

  assert.equal((await call('POST', `/api/catchup/${a.id}?date=${D}`, { to: 'today' })).status, 200);
  assert.equal((await get(a.id)).dueDate, D);

  assert.equal((await call('POST', `/api/catchup/${b.id}?date=${D}`, { to: 'later', date: '2026-12-14' })).status, 200);
  assert.equal((await get(b.id)).dueDate, '2026-12-14');
  assert.equal((await call('POST', `/api/catchup/${b.id}?date=${D}`, { to: 'later', date: '2026-12-01' })).status, 400);

  await call('POST', `/api/catchup/${c.id}?date=${D}`, { to: 'later', date: 'someday' });
  const cs = await get(c.id);
  // "No date" (still sent as someday) clears the date; the task stays open.
  assert.equal(cs.status, 'open');
  assert.equal(cs.dueDate, null);

  const never = await call('POST', `/api/catchup/${n.id}?date=${D}`, { to: 'never' });
  assert.equal((await get(n.id)).status, 'dropped');
  assert.deepEqual(never.data.was, { id: n.id, status: 'open', dueDate: '2026-12-03' });
  await call('POST', '/api/catchup/restore', { moved: [never.data.was] });
  const back = await get(n.id);
  assert.equal(back.status, 'open');
  assert.equal(back.dueDate, '2026-12-03');
  assert.ok((await deck()).includes('CU n'));

  assert.equal((await call('POST', `/api/catchup/${n.id}?date=${D}`, { to: 'sideways' })).status, 400);
  assert.equal((await call('POST', `/api/catchup/00000000-0000-4000-8000-000000000000?date=${D}`, { to: 'today' })).status, 404);
});

test('all to today moves everything carried over, and undo puts each back', async () => {
  const before = await deck();
  assert.ok(before.length > 0);
  const res = await call('POST', `/api/catchup/all?date=${D}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await deck(), []);
  await call('POST', '/api/catchup/restore', { moved: res.data.moved });
  assert.deepEqual(await deck(), before);
});
