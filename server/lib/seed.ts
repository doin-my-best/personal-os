import { sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { areas, habits, lists } from '../db/schema.js';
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
