import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { areas, habits, listItems, lists, people } from '../db/schema.js';
import { displayName, splitName } from './people.js';
import { getSetting, setSetting } from './settings.js';

/** The five areas every new account starts with (the same ones migration 0003 adds). */
export const DEFAULT_AREAS = [
  {
    id: 'work',
    name: 'Work',
    icon: 'briefcase',
    color: '#3E5FCB',
    sort: 0,
    numbered: true,
  },
  {
    id: 'home',
    name: 'Home',
    icon: 'house',
    color: '#7A4FB5',
    sort: 1,
    numbered: false,
  },
  {
    id: 'family',
    name: 'Family',
    icon: 'smile',
    color: '#D9822B',
    sort: 2,
    numbered: false,
  },
  {
    id: 'health',
    name: 'Health',
    icon: 'pulse',
    color: '#C2417A',
    sort: 3,
    numbered: false,
  },
  {
    id: 'personal',
    name: 'Personal',
    icon: 'user',
    color: '#1F8A70',
    sort: 4,
    numbered: false,
  },
];

/** Starter habits and lists for a brand-new account, once. */
export async function seed() {
  if (await getSetting('seeded', false)) return;
  const [h] = await db.select({ n: sql<number>`count(*)::int` }).from(habits);
  if (h.n === 0)
    await db.insert(habits).values([
      { name: 'Water', kind: 'count', target: 8, sort: 0 },
      { name: 'Meditate', kind: 'check', target: 1, sort: 1 },
      { name: 'Walk', kind: 'check', target: 1, sort: 2 },
    ]);
  const [l] = await db.select({ n: sql<number>`count(*)::int` }).from(lists);
  if (l.n === 0)
    await db.insert(lists).values([
      { name: 'Watch', section: 'hobbies', sort: 0 },
      { name: 'Read', section: 'hobbies', sort: 1 },
      { name: 'Listen', section: 'hobbies', sort: 2 },
      { name: 'Play', section: 'hobbies', sort: 3 },
      { name: 'Groceries', section: 'home', sort: 0 },
    ]);
  await setSetting('seeded', true);
  await setSetting('listsMerged', true);
}

/**
 * Once per account: the old starter lists "Play" and "Games" become one "Play" list (with the controller icon).
 * Only when both starters are still there under those names; lists you made or renamed are left alone.
 */
export async function mergePlayLists() {
  if (await getSetting('listsMerged', false)) return;
  const rows = await db
    .select()
    .from(lists)
    .where(and(eq(lists.section, 'hobbies'), isNull(lists.personId), inArray(lists.name, ['Play', 'Games'])));
  const play = rows.find((l) => l.name === 'Play');
  const games = rows.find((l) => l.name === 'Games');
  if (play && games && rows.length === 2) {
    await db.transaction(async (tx) => {
      const have = await tx.select({ title: listItems.title }).from(listItems).where(eq(listItems.listId, play.id));
      const titles = new Set(have.map((i) => i.title.trim().toLowerCase()));
      const moving = await tx.select().from(listItems).where(eq(listItems.listId, games.id));
      for (const item of moving) {
        const key = item.title.trim().toLowerCase();
        if (titles.has(key)) continue;
        titles.add(key);
        await tx.update(listItems).set({ listId: play.id }).where(eq(listItems.id, item.id));
      }
      // What's left in Games is only duplicates, so it goes with the list.
      await tx.delete(lists).where(eq(lists.id, games.id));
    });
    // Play takes the controller: drop an old icon choice so the default (the controller) shows.
    const icons = await getSetting<Record<string, string>>('listIcons', {});
    if (icons[play.id] && icons[play.id] !== 'gamepad') {
      const { [play.id]: _, ...rest } = icons;
      await setSetting('listIcons', rest);
    }
  }
  await setSetting('listsMerged', true);
}

/** Restore the starter areas (after a reset wiped them). */
export async function seedAreas() {
  const [a] = await db.select({ n: sql<number>`count(*)::int` }).from(areas);
  if (a.n === 0) await db.insert(areas).values(DEFAULT_AREAS);
}

/**
 * People from before first and last names and areas: split the name and give them an area. The migration does
 * this too; this catches any rows that arrived by another route (an old export, a schema-only sync). Idempotent.
 */
export async function backfillPeople() {
  const rows = await db.select({ id: people.id, name: people.name, kind: people.kind, firstName: people.firstName, area: people.area }).from(people);
  const todo = rows.filter((r) => !r.firstName || !r.area);
  if (!todo.length) return;
  const all = await db.select({ id: areas.id }).from(areas).orderBy(asc(areas.sort), asc(areas.name));
  const ids = new Set(all.map((a) => a.id));
  for (const r of todo) {
    const set: Partial<typeof people.$inferInsert> = {};
    if (!r.firstName) {
      const parts = splitName(r.name);
      Object.assign(set, parts, { name: displayName(parts.firstName, parts.lastName) });
    }
    if (!r.area) {
      const want = r.kind === 'personal' ? 'personal' : 'work';
      const area = ids.has(want) ? want : all[0]?.id;
      if (area) set.area = area;
    }
    if (Object.keys(set).length) await db.update(people).set(set).where(eq(people.id, r.id));
  }
}
