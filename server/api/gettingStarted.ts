import { and, count, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { db } from '../db/client.js';
import { events, notes, tasks } from '../db/schema.js';
import { getSetting, setSetting } from '../lib/settings.js';

/**
 * Getting started: a few first steps on Today for a new account. Each one checks itself off when you
 * actually do it. It only appears for accounts that began with it (new sign-ups), and goes away for good
 * once you've finished or said you'd rather explore on your own.
 */
type State = { startedAt: string; closedAt?: string };

export async function beginGettingStarted() {
  await setSetting('gettingStarted', { startedAt: new Date().toISOString() } satisfies State);
}

export const STEPS = ['task', 'done', 'note', 'event', 'areas', 'today', 'look'] as const;

async function progress() {
  const [[t], [d], [n], [e], calendars, preset, accent, areasSeen, todayModules, todaySeen] = await Promise.all([
    db.select({ n: count() }).from(tasks),
    db.select({ n: count() }).from(tasks).where(eq(tasks.status, 'done')),
    db.select({ n: count() }).from(notes).where(and(ne(notes.body, ''))),
    db.select({ n: count() }).from(events),
    getSetting<unknown[]>('calendars', []),
    getSetting<string | null>('themePreset', null),
    getSetting<string | null>('accent', null),
    getSetting('gsAreasSeen', false),
    getSetting<unknown>('todayModules', null),
    getSetting('gsTodaySeen', false),
  ]);
  return {
    task: t.n > 0,
    done: d.n > 0,
    note: n.n > 0,
    event: e.n > 0 || (Array.isArray(calendars) && calendars.length > 0),
    areas: !!areasSeen,
    today: todayModules !== null || !!todaySeen,
    look: preset !== null || accent !== null,
  };
}

export const gettingStartedApi = new Hono();

gettingStartedApi.get('/getting-started', async (c) => {
  const s = await getSetting<State | null>('gettingStarted', null);
  if (!s || s.closedAt) return c.json({ show: false });
  const steps = await progress();
  return c.json({ show: true, steps, done: STEPS.every((k) => steps[k]) });
});

/** Steps that are about seeing something (what areas are) count once you've been there. */
gettingStartedApi.post('/getting-started/seen/areas', async (c) => {
  await setSetting('gsAreasSeen', true);
  return c.json({ ok: true });
});

/** Opening Add or Edit on Today is enough to count "Make Today your own." */
gettingStartedApi.post('/getting-started/seen/today', async (c) => {
  await setSetting('gsTodaySeen', true);
  return c.json({ ok: true });
});

gettingStartedApi.post('/getting-started/close', async (c) => {
  const s = await getSetting<State | null>('gettingStarted', null);
  if (s) await setSetting('gettingStarted', { ...s, closedAt: new Date().toISOString() });
  return c.json({ ok: true });
});
