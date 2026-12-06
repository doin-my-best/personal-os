import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { db } = await import('../server/db/client.js');
const { tasks } = await import('../server/db/schema.js');
const { eq } = await import('drizzle-orm');
const { todayIn, addDays, weekday } = await import('../server/lib/dates.js');
const { countWords, lastReady, recapFor, weekEndFor } = await import('../server/api/recap.js');

const T = todayIn();

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

/** A finished action, marked done at noon (New York time) on a given date. */
async function doneOn(title: string, date: string, area: string | null, hour = 12) {
  const t = (await call('POST', '/api/tasks', { title, area, dueDate: date })).data;
  const at = new Date(`${date}T${String(hour).padStart(2, '0')}:00:00-05:00`);
  await db.update(tasks).set({ status: 'done', completedAt: at }).where(eq(tasks.id, t.id));
  return t;
}

test('words skip outline marks, checkboxes, and link syntax', () => {
  assert.equal(countWords('- **Professional**\n\t- [ ] Call [[person:0b5b1d3e-3a3e-4b6f-9a59-2a6c9d0b1c2d|Jen Miller]] about the deck'), 7);
  assert.equal(countWords('# Plan\n> it’s fine, really'), 4);
  assert.equal(countWords(''), 0);
});

test('weeks end on the recap day, and the recap shows once the hour comes', () => {
  // 2026-12-05 is a Saturday; with Sunday recaps, its week ends Dec 6.
  assert.equal(weekday('2026-12-05'), 6);
  assert.equal(weekEndFor('2026-12-05', 0), '2026-12-06');
  assert.equal(weekEndFor('2026-12-06', 0), '2026-12-06');
  assert.equal(lastReady('2026-12-06', 17, 0, 18), '2026-11-29');
  assert.equal(lastReady('2026-12-06', 18, 0, 18), '2026-12-06');
  assert.equal(lastReady('2026-12-05', 9, 0, 18), '2026-11-29');
});

test('recap counts the week, month, and year, by area, by day, with words and notes', async () => {
  // A full week that ends a week before the current one, so every day is in the past.
  const weekEnd = addDays(weekEndFor(T, 0), -7);
  const start = addDays(weekEnd, -6);
  await doneOn('R1', start, 'work', 9);
  await doneOn('R2', addDays(start, 2), 'work', 9);
  await doneOn('R3', addDays(start, 2), 'home', 14);
  await doneOn('R4', addDays(start, 2), null, 9);
  await doneOn('R5', addDays(start, -3), 'work'); // the week before
  await call('PUT', `/api/daily/${addDays(start, 1)}`, { body: '- Wrote five words here today' });

  const r = await recapFor(weekEnd, T);
  assert.equal(r.start, start);
  assert.equal(r.partial, false);
  assert.equal(r.done.week, 4);
  assert.equal(r.done.prevWeek, 1);
  assert.ok(r.done.year >= 4);
  assert.deepEqual(
    r.areas.map((a) => [a.id, a.done]),
    [
      ['work', 2],
      ['home', 1],
    ],
  );
  assert.equal(r.unfiled, 1);
  assert.deepEqual(r.busiest, { date: addDays(start, 2), done: 3 });
  assert.equal(r.days.length, 7);
  assert.equal(r.peakHour, 9);
  assert.equal(r.notes.words, 5);

  // The endpoint takes any date in the week.
  const viaApi = await call('GET', `/api/recap?week=${addDays(start, 3)}`);
  assert.equal(viaApi.status, 200);
  assert.equal(viaApi.data.done.week, 4);
  assert.equal((await call('GET', '/api/recap?week=nope')).status, 400);
});

test('recap settings save the day, hour, and what you have seen', async () => {
  const before = (await call('GET', '/api/recap/settings')).data;
  assert.equal(before.recapDay, 0);
  assert.equal(before.recapHour, 18);
  await call('PATCH', '/api/recap/settings', { recapDay: 5, recapHour: 9, recapSeen: before.ready });
  const after = (await call('GET', '/api/recap/settings')).data;
  assert.equal(after.recapDay, 5);
  assert.equal(after.recapHour, 9);
  assert.equal((await call('PATCH', '/api/recap/settings', { recapHour: 30 })).status, 400);
  await call('PATCH', '/api/recap/settings', { recapDay: 0, recapHour: 18 });
});
