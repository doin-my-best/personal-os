import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/client.js';
import { settings } from '../db/schema.js';

/** Settings already read in one go for this request: key to value, or undefined when it isn't saved. */
const snapshot = new AsyncLocalStorage<Map<string, unknown>>();

/** Read these settings in one query, then run `fn`; getSetting inside it answers from what was read. */
export async function withSettings<T>(keys: string[], fn: () => Promise<T>): Promise<T> {
  const rows = await db.select().from(settings).where(inArray(settings.key, keys));
  const map = new Map<string, unknown>(keys.map((k) => [k, undefined]));
  for (const r of rows) map.set(r.key, r.value);
  return snapshot.run(map, fn);
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const snap = snapshot.getStore();
  if (snap?.has(key)) {
    const v = snap.get(key);
    return v === undefined ? fallback : (v as T);
  }
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown) {
  snapshot.getStore()?.delete(key);
  if (value === null || value === undefined) {
    await db.delete(settings).where(eq(settings.key, key));
    return;
  }
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function getCaptureToken(): Promise<string> {
  let token = await getSetting<string | null>('captureToken', null);
  if (!token) {
    token = randomBytes(24).toString('base64url');
    await setSetting('captureToken', token);
  }
  return token;
}
