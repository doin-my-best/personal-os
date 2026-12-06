import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { todayIn, addDays } = await import('../server/lib/dates.js');
const { progressOf, sharesOf } = await import('../server/lib/progress.js');

const D = todayIn();

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const progress = async () => (await call('GET', `/api/days/${D}/progress`)).data;
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('a day with no plan eases toward full and never overflows', () => {
  assert.equal(progressOf({ planned: 0, credit: 0, extra: 0 }), 0);
  const few = progressOf({ planned: 0, credit: 0, extra: 2 });
  const many = progressOf({ planned: 0, credit: 0, extra: 30 });
  assert.ok(few > 0.3 && few < 0.5, `a couple of things reads as some (${few})`);
  assert.ok(many > 0.99 && many < 1, `a lot approaches full (${many})`);
  // A plan caps at full even with extra credit.
  assert.equal(progressOf({ planned: 2, credit: 3, extra: 0 }), 1);
});

test('shares sum to one, biggest first, at most four', () => {
  const { mix, total } = sharesOf(
    new Map<string | null, number>([
      ['a', 1],
      ['b', 4],
      ['c', 2],
      [null, 1],
      ['e', 0.5],
    ]),
  );
  assert.equal(mix.length, 4);
  assert.deepEqual(
    mix.map((m) => m.id),
    ['b', 'c', 'a', null],
  );
  close(
    mix.reduce((s, m) => s + m.share, 0),
    1,
  );
  assert.equal(total, 8);
});

test('progress is the share of today’s plan done, with the area mix of the work', async () => {
  const empty = await progress();
  assert.equal(empty.progress, 0);
  assert.deepEqual(empty.mix, []);

  const mk = (title: string, area: string | null, dueDate = D) => call('POST', `/api/tasks?date=${D}`, { title, area, dueDate }).then((r) => r.data);
  const a = await mk('Plan A', 'work');
  const b = await mk('Plan B', 'work');
  const c = await mk('Plan C', 'home');
  const d = await mk('Plan D', null);

  let p = await progress();
  assert.equal(p.planned, 4);
  assert.equal(p.progress, 0);

  await call('PATCH', `/api/tasks/${a.id}?date=${D}`, { status: 'done' });
  p = await progress();
  close(p.progress, 1 / 4);
  assert.deepEqual(
    p.mix.map((m: any) => [m.id, m.share]),
    [['work', 1]],
  );
  assert.match(p.mix[0].color, /^#[0-9a-fA-F]{6}$/);

  // Checking off two at once lands exactly where one by one would.
  await Promise.all([b, c].map((t) => call('PATCH', `/api/tasks/${t.id}?date=${D}`, { status: 'done' })));
  p = await progress();
  close(p.progress, 3 / 4);
  assert.equal(p.planned, 4);
  assert.deepEqual(
    p.mix.map((m: any) => m.id),
    ['work', 'home'],
  );
  close(p.mix[0].share, 2 / 3);

  // Steps on the last open task move it partway (never all the way) until it's checked off.
  const s1 = (await call('POST', `/api/tasks?date=${D}`, { title: 'Step 1', parentId: d.id })).data;
  await call('POST', `/api/tasks?date=${D}`, { title: 'Step 2', parentId: d.id });
  await call('PATCH', `/api/tasks/${s1.id}?date=${D}`, { status: 'done' });
  p = await progress();
  close(p.progress, (3 + 0.5 * 0.8) / 4);
  // The step counts toward its task's area: no area, shown as its own neutral entry.
  const none = p.mix.find((m: any) => m.id === null);
  assert.ok(none, 'no-area work has its own entry');
  assert.equal(none.color, '#9C9A92');

  await call('PATCH', `/api/tasks/${d.id}?date=${D}`, { status: 'done' });
  p = await progress();
  assert.equal(p.progress, 1);

  // Unplanned work done today (it was due tomorrow) doesn't push a finished plan past full.
  const later = await mk('Unplanned', 'health', addDays(D, 1));
  await call('PATCH', `/api/tasks/${later.id}?date=${D}`, { status: 'done' });
  p = await progress();
  assert.equal(p.progress, 1);
  assert.equal(p.planned, 4);
  assert.ok(p.mix.some((m: any) => m.id === 'health'));

  // Undoing a check-off takes the credit back.
  await call('PATCH', `/api/tasks/${a.id}?date=${D}`, { status: 'open' });
  p = await progress();
  assert.ok(p.progress < 1);
  assert.equal(p.planned, 4);
});

test('the timeline style and animation switch are saved and checked', async () => {
  const before = (await call('GET', '/api/settings')).data;
  assert.equal(before.timelineStyle, 'comet');
  assert.equal(before.timelineMotion, 'on');
  assert.equal((await call('PATCH', '/api/settings', { timelineStyle: 'garden', timelineMotion: 'off' })).status, 200);
  const after = (await call('GET', '/api/settings')).data;
  assert.equal(after.timelineStyle, 'garden');
  assert.equal(after.timelineMotion, 'off');
  assert.equal((await call('PATCH', '/api/settings', { timelineStyle: 'none' })).status, 200);
  assert.equal((await call('PATCH', '/api/settings', { timelineStyle: 'Not a style!' })).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { timelineMotion: 'sometimes' })).status, 400);
});
