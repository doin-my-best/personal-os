import { sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';

/** Next work project number for the year of `date`: A + YY + four-digit count, restarting each January. */
export async function nextProjectNumber(db: Pick<DB, 'execute'>, date: string): Promise<string> {
  const yy = date.slice(2, 4);
  const key = `A${yy}`;
  const res = await db.execute(
    sql`insert into counters (key, value) values (${key}, 1)
        on conflict (key) do update set value = counters.value + 1
        returning value`,
  );
  const rows = (res as unknown as { rows: { value: number }[] }).rows;
  return `${key}${String(rows[0].value).padStart(4, '0')}`;
}
