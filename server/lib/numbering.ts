import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { areas, tasks } from '../db/schema.js';

export const NUMBER_RE = /^A\d{6}$/;

const keyFor = (date: string) => `A${date.slice(2, 4)}`;

async function taken(db: DB, number: string) {
  const [row] = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.number, number)).limit(1);
  return !!row;
}

/** Next work task number for the year of `date`: A + YY + four-digit count, restarting each January. Skips any already in use. */
export async function nextTaskNumber(db: DB, date: string): Promise<string> {
  const key = keyFor(date);
  for (let i = 0; i < 10_000; i++) {
    const res = await db.execute(
      sql`insert into counters (key, value) values (${key}, 1)
          on conflict (key) do update set value = counters.value + 1
          returning value`,
    );
    const value = (res as unknown as { rows: { value: number }[] }).rows[0].value;
    const number = `${key}${String(value).padStart(4, '0')}`;
    if (!(await taken(db, number))) return number;
  }
  throw new Error('Ran out of numbers for this year');
}

/** What the next number will be for this year (without using it up). */
export async function peekNextNumber(db: DB, date: string): Promise<string> {
  const key = keyFor(date);
  const res = await db.execute(sql`select value from counters where key = ${key}`);
  let value = ((res as unknown as { rows: { value: number }[] }).rows[0]?.value ?? 0) + 1;
  while (await taken(db, `${key}${String(value).padStart(4, '0')}`)) value++;
  return `${key}${String(value).padStart(4, '0')}`;
}

/** Make `number` the next one handed out for its year. */
export async function setNextNumber(db: DB, number: string) {
  const key = number.slice(0, 3);
  const value = Number(number.slice(3)) - 1;
  await db.execute(
    sql`insert into counters (key, value) values (${key}, ${value})
        on conflict (key) do update set value = ${value}`,
  );
}

/** Top-level tasks in numbered areas should all carry a number; fill in any that don't (oldest first, by the year each was created). */
export async function numberWorkTasks(db: DB) {
  const missing = await db
    .select({ id: tasks.id, createdAt: tasks.createdAt })
    .from(tasks)
    .where(and(inArray(tasks.area, db.select({ id: areas.id }).from(areas).where(eq(areas.numbered, true))), isNull(tasks.parentId), isNull(tasks.number)))
    .orderBy(asc(tasks.createdAt));
  for (const t of missing) {
    const number = await nextTaskNumber(db, new Date(t.createdAt).toISOString().slice(0, 10));
    await db.update(tasks).set({ number }).where(eq(tasks.id, t.id));
  }
}
