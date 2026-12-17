import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { db } = await import('../server/db/client.js');
const { tasks } = await import('../server/db/schema.js');
const { CATALOG, MOVED_TO_PACK, earnedFrom, statsFrom, localOf, viewOf } = await import('../server/lib/collection.js');

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

const blank = {
  done: [] as { date: string; hour: number; area: string | null }[],
  areaCount: 3,
  bestStreak: 0,
  habitMet: false,
  notesWritten: 0,
  eventsAdded: 0,
  peopleAdded: 0,
  recapOpened: false,
  catchupCleared: false,
  rainyDay: false,
};
const doneOn = (date: string, n = 1, hour = 12, area: string | null = 'work') => Array.from({ length: n }, () => ({ date, hour, area }));

test('collection: every id is unique, and every locked look has a way in', () => {
  const ids = CATALOG.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const i of CATALOG) {
    if (i.free || i.placeholder) continue;
    assert.ok(i.rule || i.by, `${i.id} can be earned`);
    assert.ok(i.hint, `${i.id} has a hint`);
  }
});

test('collection: rules read the stats', () => {
  assert.equal(earnedFrom(statsFrom(blank)).size, 0);
  const s = statsFrom({ ...blank, done: [...doneOn('2027-02-01', 3), ...doneOn('2027-02-02', 3)] });
  const e = earnedFrom(s);
  assert.ok(e.has('line:garden'), '5 tasks');
  assert.ok(e.has('play:lights'), '2 days');
  assert.ok(!e.has('line:fireflies'));

  // Five of seven: days 1, 2, 4, 6, 7 of one week count; spread over two weeks they don't.
  const week = ['01', '02', '04', '06', '07'].flatMap((d) => doneOn(`2027-03-${d}`));
  assert.ok(statsFrom({ ...blank, done: week }).fiveOfSeven);
  const spread = ['01', '02', '04', '09', '11'].flatMap((d) => doneOn(`2027-03-${d}`));
  assert.ok(!statsFrom({ ...blank, done: spread }).fiveOfSeven);

  // Coming back after a week away.
  assert.ok(statsFrom({ ...blank, done: [...doneOn('2027-04-01'), ...doneOn('2027-04-09')] }).cameBack);
  assert.ok(!statsFrom({ ...blank, done: [...doneOn('2027-04-01'), ...doneOn('2027-04-07')] }).cameBack);

  // Every other color brings any color.
  const colors = earnedFrom(statsFrom({ ...blank, done: doneOn('2027-05-01', 150), peopleAdded: 1, habitMet: true, bestStreak: 30 }));
  assert.ok(colors.has('accent:custom'));
});

test('collection: surprises, and the looks they bring', () => {
  const early = earnedFrom(statsFrom({ ...blank, done: doneOn('2027-06-01', 1, 6) }));
  assert.ok(early.has('surprise:early-bird') && early.has('dot:sun'));
  const owl = earnedFrom(statsFrom({ ...blank, done: doneOn('2027-06-01', 1, 23) }));
  assert.ok(owl.has('surprise:night-owl') && owl.has('dot:star'));
  assert.ok(earnedFrom(statsFrom({ ...blank, done: doneOn('2028-01-01') })).has('surprise:new-year'));
  const big = earnedFrom(statsFrom({ ...blank, done: doneOn('2027-06-02', 15) }));
  assert.ok(big.has('surprise:big-day') && big.has('finish:confetti'));
  const spread = earnedFrom(statsFrom({ ...blank, done: [...doneOn('2027-06-03', 1, 9, 'a'), ...doneOn('2027-06-03', 1, 9, 'b'), ...doneOn('2027-06-03', 1, 9, 'c')] }));
  assert.ok(spread.has('surprise:all-areas') && spread.has('theme:sunrise'));
  // With fewer than 3 areas there's no full spread to find.
  assert.ok(!statsFrom({ ...blank, areaCount: 2, done: [...doneOn('2027-06-03', 1, 9, 'a'), ...doneOn('2027-06-03', 1, 9, 'b')] }).allAreas);
});

test('collection: local time decides the hour and date', () => {
  // 03:30 UTC is 10:30 PM the day before in New York (winter).
  assert.deepEqual(localOf(new Date('2027-01-15T03:30:00Z')), { date: '2027-01-14', hour: 22 });
});

test('collection: history arrives in one note, later unlocks each get one, and nothing repeats', async () => {
  // Past work: six tasks done at midday.
  const noon = new Date('2026-11-10T17:00:00Z');
  for (let i = 0; i < 6; i++) await db.insert(tasks).values({ title: `Old ${i}`, status: 'done', completedAt: noon });

  const first = (await call('GET', '/api/collection')).data;
  const garden = first.items.find((i: any) => i.id === 'line:garden');
  assert.equal(garden.unlocked, true);
  assert.equal(garden.fresh, false, 'history unlocks skip the celebration');
  const fireflies = first.items.find((i: any) => i.id === 'line:fireflies');
  assert.deepEqual(fireflies.progress, { current: 6, target: 25 });
  const surprise = first.items.find((i: any) => i.id === 'surprise:night-owl');
  assert.equal(surprise.name, '? ? ?');

  let msgs = (await call('GET', '/api/messages')).data.messages.filter((m: any) => m.kind === 'unlock');
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].key, 'unlock:history');

  // Four more on a second day brings 10 tasks and 2 days: Rust, the 10-task badge, and Lights out, each with its own note.
  const late = new Date('2026-11-11T17:00:00Z');
  for (let i = 0; i < 4; i++) await db.insert(tasks).values({ title: `New ${i}`, status: 'done', completedAt: late });
  const second = (await call('GET', '/api/collection')).data;
  const rust = second.items.find((i: any) => i.id === 'accent:#B4532A');
  assert.equal(rust.unlocked, true);
  assert.equal(rust.fresh, true);
  await call('GET', '/api/collection');
  msgs = (await call('GET', '/api/messages')).data.messages.filter((m: any) => m.kind === 'unlock');
  const keys = msgs.map((m: any) => m.key).sort();
  assert.deepEqual(keys, ['unlock:accent:#B4532A', 'unlock:badge:tasks-10', 'unlock:history', 'unlock:play:lights']);

  // Seen once, never celebrated again; unknown ids are ignored.
  await call('POST', '/api/collection/seen', { ids: ['accent:#B4532A', 'badge:tasks-10', 'play:lights', 'nope'] });
  const third = (await call('GET', '/api/collection')).data;
  assert.equal(third.items.filter((i: any) => i.fresh).length, 0);
  assert.equal(third.found, third.items.filter((i: any) => i.unlocked && !i.placeholder).length);
  assert.ok(third.total < third.items.length, 'placeholders aren’t counted');
});

test('collection: emptying Catch up is remembered once', async () => {
  const r = await call('POST', '/api/collection/flag', { name: 'catchupCleared' });
  assert.equal(r.status, 200);
  const view = (await call('GET', '/api/collection')).data;
  assert.equal(view.items.find((i: any) => i.id === 'badge:catchup-clear').unlocked, true);
  assert.equal((await call('POST', '/api/collection/flag', { name: 'other' })).status, 400);
});

test('collection: opening the app while it rains unlocks the Rainy day figure', async () => {
  const before = (await call('GET', '/api/collection')).data;
  assert.equal(before.items.find((i: any) => i.id === 'dot:rain').unlocked, false);
  assert.equal((await call('POST', '/api/collection/flag', { name: 'rainyDay' })).status, 200);
  const after = (await call('GET', '/api/collection')).data;
  assert.equal(after.items.find((i: any) => i.id === 'dot:rain').unlocked, true);
});

test('themes that moved into Doin’ More: nobody earns them now, and anyone who did keeps them', () => {
  for (const id of MOVED_TO_PACK) assert.ok(!CATALOG.some((i) => i.id === id), `${id} is no longer in the Collection`);
  const lots = statsFrom({ ...blank, done: Array.from({ length: 900 }, (_, n) => ({ date: `2026-0${1 + (n % 9)}-${String(1 + (n % 28)).padStart(2, '0')}`, hour: 9, area: null })) });
  const earned = earnedFrom(lots);
  for (const id of MOVED_TO_PACK) assert.ok(!earned.has(id), `${id} can't be earned anymore`);
  const view = viewOf({ unlocked: { 'theme:hellforge': '2026-11-01T00:00:00Z', 'theme:night': '2026-11-01T00:00:00Z' }, seen: [] }, lots);
  assert.deepEqual(view.kept, ['theme:hellforge']);
  assert.equal(viewOf({ unlocked: {}, seen: [] }, lots).kept.length, 0);
});
