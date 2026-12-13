import { asc, eq } from 'drizzle-orm';
import { shared } from '../db/client.js';
import { users } from '../db/schema.js';
import { type Tenant, currentTenant, withTenant } from '../db/tenant.js';
import { appTz } from './dates.js';

/** Every account, oldest first. The first is the app's owner. */
export async function allTenants(): Promise<Tenant[]> {
  const rows = await shared.select().from(users).orderBy(asc(users.createdAt));
  return rows.map((u) => ({ userId: u.id, schema: u.schema }));
}

/** The first account: the app's owner, who signs in with the setup code and owns the server-wide backup. */
export async function owner(): Promise<Tenant> {
  // The owner never changes once there is one, so it's looked up once.
  if (ownerCached) return ownerCached;
  const [first] = await shared.select().from(users).orderBy(asc(users.createdAt)).limit(1);
  if (!first) throw new Error('No owner account yet');
  ownerCached = { userId: first.id, schema: first.schema };
  return ownerCached;
}
let ownerCached: Tenant | null = null;
/** For tests that start over with a fresh database. */
export const forgetOwner = () => {
  ownerCached = null;
};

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

/**
 * The day the current account began, as YYYY-MM-DD in its own time zone. Drives first-day gentleness
 * (no recap for weeks before it existed, Daybreak held back until there's something to plan).
 */
export async function accountSince(): Promise<string | null> {
  const t = currentTenant();
  if (!t) return null;
  const [u] = await shared.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, t.userId));
  if (!u) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: appTz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(u.createdAt);
}
