import { asc } from 'drizzle-orm';
import { shared } from '../db/client.js';
import { users } from '../db/schema.js';
import { type Tenant, withTenant } from '../db/tenant.js';

/** Every account, oldest first. The first is the app's owner. */
export async function allTenants(): Promise<Tenant[]> {
  const rows = await shared.select().from(users).orderBy(asc(users.createdAt));
  return rows.map((u) => ({ userId: u.id, schema: u.schema }));
}

/** The first account: the app's owner, who signs in with the setup code and owns the server-wide backup. */
export async function owner(): Promise<Tenant> {
  const [first] = await allTenants();
  if (!first) throw new Error('No owner account yet');
  return first;
}

export const asOwner = async <T>(fn: () => Promise<T>) => withTenant(await owner(), fn);

/** Runs a background job once for each person, one at a time. One person's failure doesn't stop the rest. */
export async function forEachTenant(label: string, fn: (t: Tenant) => Promise<unknown>) {
  for (const t of await allTenants()) {
    try {
      await withTenant(t, () => fn(t));
    } catch (e) {
      console.error(`${label} failed for ${t.schema}:`, (e as Error)?.message ?? e);
    }
  }
}
