import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { db } = await import('../server/db/client.js');
const { listItems, lists } = await import('../server/db/schema.js');
const { getSetting, setSetting } = await import('../server/lib/settings.js');
const { mergePlayLists } = await import('../server/lib/seed.js');

const hobbies = async () => {
  const res = await app.request('/api/lists?section=hobbies');
  return (await res.json()) as {
    id: string;
    name: string;
    items: { title: string }[];
  }[];
};

test('lists: a new account starts with one Play list, no Games', async () => {
  const names = (await hobbies()).map((l) => l.name);
  assert.ok(names.includes('Play'));
  assert.ok(!names.includes('Games'));
  assert.equal(await getSetting('listsMerged', false), true);
});

test('lists: the old Play and Games starters merge once, without duplicates', async () => {
  const play = (await hobbies()).find((l) => l.name === 'Play')!;
  const [games] = await db.insert(lists).values({ name: 'Games', section: 'hobbies', sort: 4 }).returning();
  await db.insert(listItems).values([
    { listId: play.id, title: 'Chess' },
    { listId: games.id, title: 'chess' },
    { listId: games.id, title: 'Hades II' },
  ]);
  await setSetting('listIcons', { [play.id]: 'guitar' });
  await setSetting('listsMerged', false);

  await mergePlayLists();
  const after = await hobbies();
  assert.ok(!after.some((l) => l.name === 'Games'));
  const merged = after.find((l) => l.name === 'Play')!;
  assert.deepEqual(merged.items.map((i) => i.title).sort(), ['Chess', 'Hades II']);
  assert.equal((await getSetting<Record<string, string>>('listIcons', {}))[play.id], undefined);

  // Idempotent: a second run changes nothing, even if a Games list shows up again later.
  await db.insert(lists).values({ name: 'Games', section: 'hobbies', sort: 5 });
  await mergePlayLists();
  assert.ok((await hobbies()).some((l) => l.name === 'Games'));
});

test('lists: a renamed starter is left alone', async () => {
  for (const l of await hobbies()) if (l.name === 'Games') await app.request(`/api/lists/${l.id}`, { method: 'DELETE' });
  const play = (await hobbies()).find((l) => l.name === 'Play')!;
  const [games] = await db.insert(lists).values({ name: 'Video games', section: 'hobbies', sort: 4 }).returning();
  await setSetting('listsMerged', false);
  await mergePlayLists();
  const after = await hobbies();
  assert.ok(after.some((l) => l.id === games.id));
  assert.ok(after.some((l) => l.id === play.id));
});

test('lists: a new order sticks, and Groceries stays its own home list', async () => {
  const before = await hobbies();
  const ids = before.map((l) => l.id).reverse();
  const res = await app.request('/api/lists/reorder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
  assert.equal(res.status, 200);
  assert.deepEqual((await hobbies()).map((l) => l.id), ids);
  const home = (await (await app.request('/api/lists?section=home')).json()) as { name: string }[];
  assert.ok(home.some((l) => l.name === 'Groceries'));
  assert.ok(!(await hobbies()).some((l) => l.name === 'Groceries'));
});
