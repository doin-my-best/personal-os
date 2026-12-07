import { asc, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { areas, habits, lists, people } from '../db/schema.js';
import { displayName, splitName } from './people.js';
import { getSetting, setSetting } from './settings.js';

/** The five areas every new account starts with (the same ones migration 0003 adds). */
export const DEFAULT_AREAS = [
  { id: 'work', name: 'Work', icon: 'briefcase', color: '#3E5FCB', sort: 0, numbered: true },
  { id: 'home', name: 'Home', icon: 'house', color: '#7A4FB5', sort: 1, numbered: false },
  { id: 'family', name: 'Family', icon: 'smile', color: '#D9822B', sort: 2, numbered: false },
  { id: 'health', name: 'Health', icon: 'pulse', color: '#C2417A', sort: 3, numbered: false },
  { id: 'personal', name: 'Personal', icon: 'user', color: '#1F8A70', sort: 4, numbered: false },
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
      { name: 'Games', section: 'hobbies', sort: 4 },
      { name: 'Groceries', section: 'home', sort: 0 },
    ]);
  await setSetting('seeded', true);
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
