import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { todayIn, addDays } = await import('../server/lib/dates.js');
const { streakOf, scheduledOn, weekday, summaryOf } = await import('../server/lib/habits.js');

const T = todayIn();

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const days = (...ds: string[]) => new Set(ds);

test('weekday bits decide which days a habit applies to', () => {
  // 2026-12-06 is a Sunday.
  assert.equal(weekday('2026-12-06'), 0);
  assert.equal(scheduledOn(127, '2026-12-06'), true);
  assert.equal(scheduledOn(2 | 4 | 8 | 16 | 32, '2026-12-06'), false); // weekdays only
  assert.equal(scheduledOn(2 | 4 | 8 | 16 | 32, '2026-12-07'), true);
});

test('streaks: today not yet done keeps the run, and is at risk', () => {
  const met = days('2026-12-03', '2026-12-04', '2026-12-05');
  const s = streakOf(met, 127, '2026-12-06', '2026-11-01');
  assert.deepEqual(s, { current: 3, best: 3, atRisk: true });
  const done = streakOf(new Set([...met, '2026-12-06']), 127, '2026-12-06', '2026-11-01');
  assert.deepEqual(done, { current: 4, best: 4, atRisk: false });
});

test('streaks: a missed day breaks the run, best remembers the longest', () => {
  const met = days('2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-12-04', '2026-12-05');
  const s = streakOf(met, 127, '2026-12-06', '2026-11-01');
  assert.equal(s.current, 2);
  assert.equal(s.best, 4);
  assert.equal(streakOf(new Set(), 127, '2026-12-06', '2026-11-01').atRisk, false);
});

test('streaks skip days the habit does not apply to', () => {
  // Weekdays only: Fri Dec 4 and Mon Dec 7 met, with the weekend in between, is a run of 2 on Monday.
  const weekdays = 2 | 4 | 8 | 16 | 32;
  const s = streakOf(days('2026-12-03', '2026-12-04', '2026-12-07'), weekdays, '2026-12-07', '2026-11-01');
  assert.equal(s.current, 3);
  // On Sunday (not scheduled), Friday's run is still current and nothing is at risk.
  const sun = streakOf(days('2026-12-03', '2026-12-04'), weekdays, '2026-12-06', '2026-11-01');
  assert.deepEqual(sun, { current: 2, best: 2, atRisk: false });
});

test('habits API: new fields, today only shows scheduled habits, streaks come back', async () => {
  const notToday = 127 & ~(1 << weekday(T));
  const off = (await call('POST', '/api/habits', { name: 'Not today', days: notToday })).data;
  const read = (await call('POST', '/api/habits', { name: 'Read', kind: 'count', target: 20, unit: 'pages', area: 'personal', note: 'Before bed' })).data;
  assert.equal(read.unit, 'pages');
  assert.equal(read.area, 'personal');
  assert.equal((await call('POST', '/api/habits', { name: 'Bad area', area: 'nope' })).status, 400);

  for (const n of [1, 2, 3]) await call('PUT', `/api/habits/${read.id}/log`, { date: addDays(T, -n), value: 20 });
  await call('PUT', `/api/habits/${read.id}/log`, { date: T, value: 5 });

  const today = (await call('GET', `/api/today?date=${T}`)).data;
  const names = today.habits.map((h: any) => h.name);
  assert.ok(names.includes('Read'));
  assert.ok(!names.includes('Not today'));
  const r = today.habits.find((h: any) => h.name === 'Read');
  assert.equal(r.today, 5);
  assert.deepEqual(r.streak, { current: 3, best: 3, atRisk: true });
  assert.equal(r.week.length, 7);

  // Settings sees every habit, hidden ones too.
  await call('PATCH', `/api/habits/${off.id}`, { archived: true });
  const all = (await call('GET', `/api/habits?date=${T}`)).data;
  assert.ok(all.find((h: any) => h.id === off.id).archived);

  // Reorder.
  await call('POST', '/api/habits/reorder', { ids: [read.id, off.id] });
  const again = (await call('GET', `/api/habits?date=${T}`)).data;
  assert.equal(again[0].id, read.id);
});

test('habits API: ?history=N returns N days per habit, oldest first, ending today', async () => {
  const h = (await call('POST', '/api/habits', { name: 'History check', kind: 'count', target: 3, days: 127 })).data;
  await call('PUT', `/api/habits/${h.id}/log`, { date: addDays(T, -2), value: 3 });
  await call('PUT', `/api/habits/${h.id}/log`, { date: addDays(T, -1), value: 1 });
  const plain = (await call('GET', `/api/habits?date=${T}`)).data.find((x: any) => x.id === h.id);
  assert.equal(plain.history, undefined);
  const list = (await call('GET', `/api/habits?date=${T}&history=14`)).data;
  const mine = list.find((x: any) => x.id === h.id);
  assert.equal(mine.history.length, 14);
  assert.equal(mine.history[13].date, T);
  assert.equal(mine.history[0].date, addDays(T, -13));
  assert.deepEqual(mine.history[11], { date: addDays(T, -2), value: 3, scheduled: true });
  assert.equal(mine.history[12].value, 1);
  // Capped, never unbounded.
  const big = (await call('GET', `/api/habits?date=${T}&history=99999`)).data.find((x: any) => x.id === h.id);
  assert.equal(big.history.length, 400);
  await call('DELETE', `/api/habits/${h.id}`);
});

test('summary: this month counts only scheduled days, from when the habit began, up to today', () => {
  // Weekdays only (Mon to Fri). Dec 2026: the 1st is a Tuesday; today is Monday the 7th.
  const WEEKDAYS = 2 | 4 | 8 | 16 | 32;
  const met = days('2026-12-01', '2026-12-02', '2026-12-04', '2026-12-07');
  const s = summaryOf(met, WEEKDAYS, '2026-12-07', '2026-11-20', 4);
  // Scheduled so far: Tue 1, Wed 2, Thu 3, Fri 4, Mon 7 = 5; met 4. The weekend doesn't count.
  assert.deepEqual(s.month, { month: '2026-12', done: 4, scheduled: 5 });
  // Six months, oldest first, ending with this one.
  assert.deepEqual(s.months.map((m) => m.month), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  // Before the habit began, nothing was scheduled; November counts from the 20th (a Friday): 20, 23 to 27, 30 = 7 weekdays.
  assert.equal(s.months[3].scheduled, 0);
  assert.equal(s.months[4].scheduled, 7);
  assert.equal(s.allTime, 4);
});

test('summary: a habit started mid-month is not held to the whole month', () => {
  const s = summaryOf(days('2026-12-05', '2026-12-06'), 127, '2026-12-07', '2026-12-05', 2);
  // Every day, since the 5th: the 5th, 6th, and 7th scheduled; today (the 7th) not done yet.
  assert.deepEqual(s.month, { month: '2026-12', done: 2, scheduled: 3 });
});

test('best streak survives a break, counting only scheduled days', () => {
  const MWF = 2 | 8 | 32;
  // Mon 23, Wed 25, Fri 27 Nov met (3 in a row on scheduled days), Mon 30 missed, Wed Dec 2 met.
  const met = days('2026-11-23', '2026-11-25', '2026-11-27', '2026-12-02');
  const s = streakOf(met, MWF, '2026-12-03', '2026-11-01');
  assert.equal(s.best, 3);
  assert.equal(s.current, 1);
});

test('the habits list carries a summary with all-time days met', async () => {
  const h = (await call('POST', '/api/habits', { name: 'Summary check' })).data;
  await call('PUT', `/api/habits/${h.id}/log`, { date: T, value: 1 });
  await call('PUT', `/api/habits/${h.id}/log`, { date: addDays(T, -1), value: 1 });
  const list = (await call('GET', `/api/habits?date=${T}`)).data;
  const mine = list.find((x: any) => x.id === h.id);
  assert.equal(mine.summary.allTime, 2);
  assert.equal(mine.summary.months.length, 6);
  assert.ok(mine.summary.month.done >= 1);
});
