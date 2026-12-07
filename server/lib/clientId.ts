import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { db } from '../db/client.js';

/**
 * Creates can carry an id the app made itself, so a new thing shows on screen (and can be edited) before the
 * server answers. A retry of the same create finds the row already there and returns it, so a save that's
 * sent twice over a bad signal never makes two.
 */
const ClientId = z.object({ id: z.string().uuid().optional() });

/** The client's id from a create body, if it sent a valid one. */
export function clientId(body: unknown): string | undefined {
  const r = ClientId.safeParse(body);
  return r.success ? r.data.id : undefined;
}

/** The row with this id, if a create for it already went through. */
export async function already<T extends PgTable & { id: PgColumn }>(table: T, id: string | undefined) {
  if (!id) return null;
  const [row] = await db
    .select()
    .from(table as PgTable)
    .where(eq(table.id, id));
  return (row as Record<string, unknown> | undefined) ?? null;
}
