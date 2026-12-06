import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { todayIn, addDays } = await import('../server/lib/dates.js');

const D = todayIn();

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('done dots list what was finished today, earliest first, with steps taking their action’s area', async () => {
  const a = (await call('POST', `/api/tasks?date=${D}`, { title: 'Dots first', area: 'work', dueDate: D })).data;
  const b = (await call('POST', `/api/tasks?date=${D}`, { title: 'Dots second', area: 'home', dueDate: D })).data;
  const step = (await call('POST', `/api/tasks?date=${D}`, { title: 'Dots step', parentId: a.id })).data;
  await call('POST', `/api/tasks?date=${D}`, { title: 'Dots still open', area: 'work', dueDate: D });
  await call('PATCH', `/api/tasks/${step.id}?date=${D}`, { status: 'done' });
  await sleep(15);
  await call('PATCH', `/api/tasks/${a.id}?date=${D}`, { status: 'done' });
  await sleep(15);
  await call('PATCH', `/api/tasks/${b.id}?date=${D}`, { status: 'done' });

  const dots = (await call('GET', `/api/days/${D}/done`)).data.filter((x: any) => x.title.startsWith('Dots'));
  assert.deepEqual(
    dots.map((x: any) => x.title),
    ['Dots step', 'Dots first', 'Dots second'],
  );
  assert.equal(dots[0].area, 'work');
  assert.equal(dots[2].area, 'home');
  assert.ok(dots.every((x: any) => typeof x.completedAt === 'string'));

  // Undoing a finish takes its dot away.
  await call('PATCH', `/api/tasks/${b.id}?date=${D}`, { status: 'open' });
  const after = (await call('GET', `/api/days/${D}/done`)).data.map((x: any) => x.title);
  assert.ok(!after.includes('Dots second'));
  assert.equal((await call('GET', '/api/days/not-a-date/done')).status, 400);
});

test('That’ll do moves only the chosen actions, records the day, and can be reopened', async () => {
  const keep = (await call('POST', `/api/tasks?date=${D}`, { title: 'Close keep', area: 'work', dueDate: D })).data;
  const move = (await call('POST', `/api/tasks?date=${D}`, { title: 'Close move', area: 'family', dueDate: D })).data;
  const done = (await call('POST', `/api/tasks?date=${D}`, { title: 'Close done', dueDate: D })).data;
  await call('PATCH', `/api/tasks/${done.id}?date=${D}`, { status: 'done' });

  assert.equal((await call('GET', `/api/days/${D}`)).data.closed, null);
  const closed = await call('POST', `/api/days/${D}/close`, { move: [move.id, done.id], wentWell: '  Shipped the plan  ' });
  assert.equal(closed.status, 200);
  // A finished action is never moved, even if asked.
  assert.deepEqual(closed.data.moved, [move.id]);
  assert.equal(closed.data.day.wentWell, 'Shipped the plan');
  const doneToday = (await call('GET', `/api/days/${D}/done`)).data.length;
  assert.equal(closed.data.day.doneCount, doneToday);

  assert.equal((await call('GET', `/api/tasks/${move.id}`)).data.task.dueDate, addDays(D, 1));
  assert.equal((await call('GET', `/api/tasks/${keep.id}`)).data.task.dueDate, D);
  assert.equal((await call('GET', `/api/tasks/${done.id}`)).data.task.dueDate, D);

  const day = (await call('GET', `/api/days/${D}`)).data.closed;
  assert.equal(day.date, D);
  assert.ok(day.closedAt);

  // Closing again updates the same day rather than adding another.
  await call('POST', `/api/days/${D}/close`, { wentWell: 'Even better' });
  await call('POST', `/api/days/${addDays(D, -1)}/close`, {});
  const list = (await call('GET', '/api/days')).data;
  assert.ok(Array.isArray(list[0].marks));
  assert.equal(typeof (list.find((r: any) => r.date === D)?.marks[0]?.m), 'number');
  assert.deepEqual(
    list.map((r: any) => r.date),
    [D, addDays(D, -1)],
  );
  assert.equal(list[0].wentWell, 'Even better');

  assert.equal((await call('DELETE', `/api/days/${D}/close`)).status, 200);
  assert.equal((await call('GET', `/api/days/${D}`)).data.closed, null);
  // Reopening leaves moved actions where they went.
  assert.equal((await call('GET', `/api/tasks/${move.id}`)).data.task.dueDate, addDays(D, 1));

  assert.equal((await call('POST', `/api/days/${D}/close`, { move: ['nope'] })).status, 400);
});
