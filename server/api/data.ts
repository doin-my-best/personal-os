import { notInArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { db } from '../db/client.js';
import {
  areas,
  counters,
  days,
  eventPeople,
  events,
  habitLogs,
  habits,
  links,
  listItems,
  lists,
  meetingPeople,
  messages,
  notes,
  people,
  settings,
  tasks,
} from '../db/schema.js';
import { renderVault } from '../export/markdown.js';
import { zipFiles } from '../export/zip.js';
import { appTz, todayIn } from '../lib/dates.js';
import { seed, seedAreas } from '../lib/seed.js';
import { RestoreError, restoreAll } from '../export/restore.js';

/**
 * Settings that belong to the sign-in and the plumbing, not to your stuff. Export leaves them out (some are
 * secrets), and a fresh start keeps them, so you stay signed in and the iPhone Shortcut and backup keep working.
 */
/** Kept through Start fresh: sign-in and backup bookkeeping, and your time zone (it's about where you are, not what you made). */
const KEEP = ['ownerId', 'captureToken', 'vaultDirty', 'vaultLastSync', 'vaultLastError', 'tz'];

/** Calendar links are private: export keeps each calendar's name and color but never its link. */
function scrub(key: string, value: unknown): unknown {
  if (key !== 'calendars' || !Array.isArray(value)) return value;
  return value.map((cal) => {
    if (!cal || typeof cal !== 'object') return cal;
    const { url: _url, ...rest } = cal as Record<string, unknown>;
    return rest;
  });
}

export async function exportAll() {
  const [a, t, n, p, mp, e, ep, l, ls, li, h, hl, d, m, s] = await Promise.all([
    db.select().from(areas),
    db.select().from(tasks),
    db.select().from(notes),
    db.select().from(people),
    db.select().from(meetingPeople),
    db.select().from(events),
    db.select().from(eventPeople),
    db.select().from(links),
    db.select().from(lists),
    db.select().from(listItems),
    db.select().from(habits),
    db.select().from(habitLogs),
    db.select().from(days),
    db.select().from(messages),
    db.select().from(settings).where(notInArray(settings.key, KEEP)),
  ]);
  return {
    app: 'Doin’ My Best',
    version: 1,
    exportedAt: new Date().toISOString(),
    areas: a,
    tasks: t,
    notes: n,
    people: p,
    events: e,
    eventPeople: ep,
    notePeople: mp,
    links: l,
    lists: ls,
    listItems: li,
    habits: h,
    habitLogs: hl,
    days: d,
    messages: m,
    settings: Object.fromEntries(s.map((r) => [r.key, scrub(r.key, r.value)])),
  };
}

/** Wipe everything that's yours and put back exactly what a brand-new account starts with. */
export async function resetAll() {
  await db.transaction(async (tx) => {
    // Children first, so nothing points at a row that's already gone.
    await tx.delete(eventPeople);
    await tx.delete(meetingPeople);
    await tx.delete(links);
    await tx.delete(listItems);
    await tx.delete(habitLogs);
    await tx.delete(tasks);
    await tx.delete(notes);
    await tx.delete(events);
    await tx.delete(people);
    await tx.delete(lists);
    await tx.delete(habits);
    await tx.delete(days);
    await tx.delete(messages);
    await tx.delete(counters);
    await tx.delete(areas);
    await tx.delete(settings).where(notInArray(settings.key, KEEP));
  });
  await seedAreas();
  await seed();
}

export const dataApi = new Hono();

dataApi.get('/export', async (c) => {
  const body = JSON.stringify(await exportAll(), null, 2);
  c.header('Content-Type', 'application/json; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="doin-my-best-${todayIn()}.json"`);
  c.header('Cache-Control', 'no-store');
  return c.body(body);
});

/** The readable copy: the markdown vault (the same files the GitHub backup writes) in a .zip. */
dataApi.get('/export/markdown', async (c) => {
  const at = new Date();
  const zip = zipFiles(await renderVault({ madeAt: at }), { at, timeZone: appTz() });
  c.header('Content-Type', 'application/zip');
  c.header('Content-Disposition', `attachment; filename="doin-my-best-${todayIn()}.zip"`);
  c.header('Cache-Control', 'no-store');
  return c.body(zip);
});

dataApi.post('/reset', async (c) => {
  const { confirm } = await c.req.json<{ confirm?: string }>().catch(() => ({ confirm: undefined }));
  if ((confirm ?? '').trim().toLowerCase() !== 'start fresh') throw new HTTPException(400, { message: 'Type “start fresh” to confirm.' });
  await resetAll();
  return c.json({ ok: true });
});


/** Import: puts everything back from a full backup (.json), replacing what's here. Typing "replace" confirms. */
dataApi.post('/import', async (c) => {
  const body = await c.req.json<{ confirm?: string; backup?: unknown }>().catch(() => null);
  if (!body) throw new HTTPException(400, { message: 'That file couldn’t be read.' });
  if ((body.confirm ?? '').trim().toLowerCase() !== 'replace') throw new HTTPException(400, { message: 'Type “replace” to confirm.' });
  try {
    const r = await restoreAll(body.backup);
    return c.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof RestoreError) throw new HTTPException(400, { message: e.message });
    console.error('import failed', e);
    throw new HTTPException(400, { message: 'That backup couldn’t be brought in, so nothing changed. It may be from a newer version, or damaged.' });
  }
});
