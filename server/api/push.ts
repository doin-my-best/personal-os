import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import * as webpush from 'web-push';
import { z } from 'zod';
import { db } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { appTz, todayIn } from '../lib/dates.js';
import { instant, ownOccurrences } from '../lib/events.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { currentPlan } from './plan.js';
import { asOwner, forEachTenant, owner } from '../lib/accounts.js';
import { currentTenant } from '../db/tenant.js';

/**
 * Notifications, sent as web push to the devices you've turned them on for (on iPhone, the app has to be on your
 * Home Screen). Nothing here needs a secret typed in anywhere: the server makes its own signing keys the first time
 * and keeps them with your other settings.
 *
 * What gets sent is decided by `checkDue`, which looks at a short window of time and sends anything that falls in
 * it, remembering what it already sent. It runs every minute while the server is awake, and `/api/push/tick` lets
 * an outside clock wake the server to run it on schedule.
 */

type Sub = { endpoint: string; keys: { p256dh: string; auth: string }; device: string; added: string };
export type PushPrefs = {
  /** Minutes before a timed event; null for none. */
  events: number | null;
  /** Tasks that have a time. */
  tasks: boolean;
  /** "HH:MM" for the morning Daybreak nudge, or null. */
  daybreak: string | null;
  /** When the week's recap is ready, on the day and hour set in Settings › Recap. */
  recap: boolean;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
};
const DEFAULT_PREFS: PushPrefs = { events: 10, tasks: true, daybreak: null, recap: false, quiet: true, quietFrom: '22:00', quietTo: '07:00' };

/** The app's one key pair for web push, kept with the owner's settings and held in memory once loaded. */
let vapid: { publicKey: string; privateKey: string } | null = null;
export async function loadPushKeys() {
  if (vapid) return vapid;
  vapid = await asOwner(async () => {
    let k = await getSetting<{ publicKey: string; privateKey: string } | null>('push:vapid', null);
    if (!k) {
      k = webpush.generateVAPIDKeys();
      await setSetting('push:vapid', k);
    }
    return k;
  });
  webpush.setVapidDetails('mailto:hey@gobiondo.dev', vapid.publicKey, vapid.privateKey);
  return vapid;
}
const keys = () => {
  if (!vapid) throw new Error('Push keys not loaded');
  return vapid;
};
const subs = () => getSetting<Sub[]>('push:subs', []);
export const pushPrefs = async () => ({ ...DEFAULT_PREFS, ...(await getSetting<Partial<PushPrefs>>('push:prefs', {})) });

/** The token an outside clock uses to call /api/push/tick, made once and kept with the owner's settings. */
export async function tickToken() {
  return asOwner(async () => {
    let t = await getSetting<string | null>('push:tick', null);
    if (!t) {
      t = randomBytes(18).toString('base64url');
      await setSetting('push:tick', t);
    }
    return t;
  });
}

/** How a notification leaves the server. Tests swap in a stand-in so nothing goes out over the network. */
let sender: (sub: Sub, body: string) => Promise<unknown> = (sub, body) => webpush.sendNotification(sub, body, { TTL: 60 * 30 });
export function setPushSenderForTests(fn: (sub: { endpoint: string }, body: string) => Promise<unknown>) {
  sender = fn;
}

/** Sends to every device, dropping any the phone has since turned off. */
export async function sendAll(payload: { title: string; body: string; url?: string; tag?: string }) {
  keys();
  const list = await subs();
  if (!list.length) return 0;
  let sent = 0;
  const keep: Sub[] = [];
  for (const s of list) {
    try {
      await sender(s, JSON.stringify(payload));
      sent++;
      keep.push(s);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code !== 404 && code !== 410) keep.push(s);
    }
  }
  if (keep.length !== list.length) await setSetting('push:subs', keep);
  return sent;
}

const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: appTz(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const inQuiet = (p: PushPrefs, now: Date) => {
  if (!p.quiet) return false;
  const t = hm(now);
  return p.quietFrom <= p.quietTo ? t >= p.quietFrom && t < p.quietTo : t >= p.quietFrom || t < p.quietTo;
};
const clock = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: appTz(), hour: 'numeric', minute: '2-digit' }).format(d);

/** Sends whatever came due since the last check (at most the last 30 minutes), once each. */
export async function checkDue(now = new Date()): Promise<{ due: number; sent: number }> {
  const p = await pushPrefs();
  if (!(await subs()).length) return { due: 0, sent: 0 };
  const last = new Date(await getSetting<string>('push:last', new Date(now.getTime() - 60_000).toISOString()));
  const from = new Date(Math.max(last.getTime(), now.getTime() - 30 * 60_000));
  await setSetting('push:last', now.toISOString());
  const sentLog = await getSetting<Record<string, string>>('push:sent', {});
  const due: { id: string; title: string; body: string; url: string }[] = [];
  const within = (at: Date) => at > from && at <= now;
  const today = todayIn();

  if (p.events !== null) {
    for (const o of await ownOccurrences(today, today)) {
      if (o.allDay) continue;
      const start = new Date(o.start);
      const at = new Date(start.getTime() - p.events * 60_000);
      if (within(at)) due.push({ id: `event:${o.id}`, title: o.title, body: p.events ? `In ${p.events} minutes, at ${clock(start)}` : `Starting now`, url: '/calendar' });
    }
  }
  if (p.tasks) {
    const rows = await db
      .select({ id: tasks.id, title: tasks.title, dueTime: tasks.dueTime })
      .from(tasks)
      .where(and(eq(tasks.dueDate, today), isNotNull(tasks.dueTime), ne(tasks.status, 'done')));
    for (const t of rows) {
      const at = instant(today, t.dueTime!);
      if (within(at)) due.push({ id: `task:${t.id}@${today}`, title: t.title, body: `Due at ${clock(at)}`, url: '/' });
    }
  }
  if (p.daybreak && within(instant(today, p.daybreak))) {
    due.push({ id: `daybreak:${today}`, title: 'Good morning', body: 'Take a minute to plan your day.', url: '/daybreak' });
  }
  if (p.recap) {
    // On the day and hour picked in Settings › Recap.
    const day = await getSetting<number>('recapDay', 0);
    const hour = await getSetting<number>('recapHour', 18);
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: appTz(), weekday: 'short' }).format(now));
    if (weekday === day && within(instant(today, `${String(hour).padStart(2, '0')}:00`))) due.push({ id: `recap:${today}`, title: 'Your week, in review', body: 'Your weekly recap is ready.', url: '/recap' });
  }

  // The promise on the Doin' More page: a heads-up 3 days before a free trial ends.
  const plan = await currentPlan(now);
  if (plan.tier === 'trial' && plan.until) {
    const warn = new Date(new Date(plan.until).getTime() - 3 * 86_400_000);
    if (warn <= now) due.push({ id: `trial-ends:${plan.until}`, title: 'Your free trial ends in 3 days', body: 'Nothing you made goes anywhere. Pick a plan if you’d like to keep Doin’ More.', url: '/settings/more' });
  }
  // And 3 days before every renewal, so a charge is never a surprise.
  if (plan.tier === 'plus' && plan.renews !== false && plan.until) {
    const warn = new Date(new Date(plan.until).getTime() - 3 * 86_400_000);
    const price = plan.amount ? `$${plan.amount}` : 'Your plan';
    if (warn <= now && new Date(plan.until) > now)
      due.push({ id: `renews:${plan.until}`, title: 'Doin’ More renews in 3 days', body: `${price} renews soon. You can change or cancel in one tap.`, url: '/settings/more' });
  }

  const quiet = inQuiet(p, now);
  let n = 0;
  let fresh = 0;
  for (const d of due) {
    if (sentLog[d.id]) continue;
    fresh++;
    sentLog[d.id] = now.toISOString();
    if (quiet) continue;
    n += await sendAll({ title: d.title, body: d.body, url: d.url, tag: d.id });
  }
  // Forget anything older than two days.
  const cutoff = now.getTime() - 2 * 86_400_000;
  for (const [k, v] of Object.entries(sentLog)) if (new Date(v).getTime() < cutoff) delete sentLog[k];
  await setSetting('push:sent', sentLog);
  if (fresh) console.log(`notifications: ${fresh} due, ${n} delivered`);
  return { due: fresh, sent: n };
}

/** Public: an outside clock calls this with the token to wake the server and send what's due. */
export const pushTick = new Hono();
pushTick.all('/push/tick', async (c) => {
  if (c.req.query('key') !== (await tickToken())) return c.json({ error: 'Not allowed' }, 403);
    // For testing outside production, ?at= checks as if it were that moment.
  const at = process.env.NODE_ENV !== 'production' && c.req.query('at') ? new Date(c.req.query('at')!) : new Date();
  // One check at a time: the outside clock and the server's own minute timer never run side by side, so the
  // same reminder can't go out twice.
  if (checking) return c.json({ ok: true, busy: true, due: 0, sent: 0 });
  let due = 0;
  let sent = 0;
  checking = true;
  try {
    await forEachTenant('notifications tick', async () => {
      const r = await checkDue(at);
      due += r.due;
      sent += r.sent;
    });
  } finally {
    checking = false;
  }
  return c.json({ ok: true, due, sent });
});

export const pushApi = new Hono();

pushApi.get('/push', async (c) => {
  const list = await subs();
  const origin = new URL(c.req.url).origin;
  // The wake-up link is the server's, so only the owner sees it.
  const isOwner = currentTenant()?.userId === (await owner()).userId;
  return c.json({
    publicKey: keys().publicKey,
    devices: list.map((s) => ({ endpoint: s.endpoint, device: s.device, added: s.added })),
    prefs: await pushPrefs(),
    tickUrl: isOwner ? `${origin}/os/api/push/tick?key=${await tickToken()}` : null,
  });
});

const subSchema = z.object({
  subscription: z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string(), auth: z.string() }) }),
  device: z.string().max(80),
});
pushApi.post('/push/subscribe', async (c) => {
  const body = subSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'That didn’t look right.' }, 400);
  const list = (await subs()).filter((s) => s.endpoint !== body.data.subscription.endpoint);
  list.push({ ...body.data.subscription, device: body.data.device, added: new Date().toISOString() });
  await setSetting('push:subs', list);
  return c.json({ ok: true });
});

pushApi.post('/push/unsubscribe', async (c) => {
  const { endpoint } = (await c.req.json().catch(() => ({}))) as { endpoint?: string };
  await setSetting(
    'push:subs',
    (await subs()).filter((s) => s.endpoint !== endpoint),
  );
  return c.json({ ok: true });
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const prefSchema = z
  .object({
    events: z.number().int().min(0).max(120).nullable(),
    tasks: z.boolean(),
    daybreak: time.nullable(),
    recap: z.boolean(),
    quiet: z.boolean(),
    quietFrom: time,
    quietTo: time,
  })
  .partial();
pushApi.patch('/push/prefs', async (c) => {
  const body = prefSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: 'That didn’t look right.' }, 400);
  const next = { ...(await pushPrefs()), ...body.data };
  await setSetting('push:prefs', next);
  return c.json(next);
});

pushApi.post('/push/test', async (c) => {
  const n = await sendAll({ title: 'Doin’ My Best', body: 'Notifications are on. This is what they’ll look like.', url: '/', tag: 'test' });
  return c.json({ sent: n });
});

/** While the server is awake, check every minute. */
let checking = false;

export function startPushClock() {
  const run = () => {
    if (checking) return;
    checking = true;
    forEachTenant('notifications check', () => checkDue())
      .catch((e) => console.error('notifications check failed:', (e as Error)?.message ?? e))
      .finally(() => (checking = false));
  };
  setTimeout(run, 5_000);
  setInterval(run, 60_000).unref?.();
}
