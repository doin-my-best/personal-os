import { randomUUID } from 'node:crypto';
import { and, eq, isNotNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.js';
import { notes, people } from '../db/schema.js';
import { RateLimited, checkPublicUrl, clockIn, eventsInRange, eventsOnDay, fetchIcs, forget } from '../lib/calendar.js';
import { appTz, addDays, clientDate, isDate } from '../lib/dates.js';
import { type Occurrence, byStart, ownOccurrences, touchesDay } from '../lib/events.js';
import { getSetting, setSetting } from '../lib/settings.js';

/** A connected calendar. The link is a secret: it never goes back to the browser in full. */
type Calendar = { id: string; name: string; color: string; url: string };

const getCalendars = () => getSetting<Calendar[]>('calendars', []);
const saveCalendars = (list: Calendar[]) => setSetting('calendars', list.length ? list : null);

/** Enough of the link to recognize it. */
const masked = (url: string) => {
  const u = new URL(url);
  return `${u.host}${u.pathname.length > 18 ? `${u.pathname.slice(0, 12)}…` : u.pathname}`;
};

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const icsUrl = z
  .string()
  .trim()
  .transform((s) => s.replace(/^webcals?:\/\//i, 'https://'))
  .pipe(z.string().url().refine((s) => s.startsWith('https://'), 'Use the https calendar link'));

export const calendarApi = new Hono();

calendarApi.get('/calendars', async (c) => {
  const list = await getCalendars();
  return c.json(list.map(({ url, ...rest }) => ({ ...rest, link: masked(url) })));
});

calendarApi.post('/calendars', async (c) => {
  const body = z.object({ name: z.string().trim().min(1).max(60), url: icsUrl, color }).parse(await c.req.json());
  // Read it once now so a bad link fails here, not silently on Today.
  let pending = false;
  try {
    await checkPublicUrl(body.url);
  } catch (e) {
    return c.json({ error: `Couldn’t use that link: ${(e as Error).message}` }, 400);
  }
  try {
    eventsOnDay(await fetchIcs(body.url, true), 'check', clientDate(undefined));
  } catch (e) {
    // Rate-limited isn't a bad link: keep it and let Today load it once Google allows.
    if (e instanceof RateLimited && /^https:\/\/calendar\.google\.com\/calendar\/ical\//.test(body.url)) pending = true;
    else return c.json({ error: `Couldn’t read that calendar: ${(e as Error).message}` }, 400);
  }
  const list = await getCalendars();
  const cal = { id: randomUUID(), ...body };
  await saveCalendars([...list, cal]);
  return c.json({ id: cal.id, name: cal.name, color: cal.color, link: masked(cal.url), pending }, 201);
});

calendarApi.patch('/calendars/:id', async (c) => {
  const body = z.object({ name: z.string().trim().min(1).max(60).optional(), color: color.optional() }).parse(await c.req.json());
  const list = await getCalendars();
  const i = list.findIndex((x) => x.id === c.req.param('id'));
  if (i < 0) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
  list[i] = { ...list[i], ...body };
  await saveCalendars(list);
  return c.json({ ok: true });
});

calendarApi.delete('/calendars/:id', async (c) => {
  const list = await getCalendars();
  const gone = list.find((x) => x.id === c.req.param('id'));
  if (gone) forget(gone.url);
  await saveCalendars(list.filter((x) => x.id !== c.req.param('id')));
  return c.json({ ok: true });
});

/** A person's birthday as a read-only, all-day calendar item. */
export type BirthdayItem = Omit<Occurrence, 'source'> & { source: 'birthday'; personId: string; age: number | null };

/**
 * Birthdays from People that fall between two dates (inclusive). Stored as YYYY-MM-DD, or --MM-DD
 * when the year isn't known. Feb 29 shows on Feb 28 in other years.
 */
export async function birthdaysBetween(from: string, to: string): Promise<BirthdayItem[]> {
  const rows = await db.select({ id: people.id, name: people.name, birthday: people.birthday }).from(people).where(isNotNull(people.birthday));
  const out: BirthdayItem[] = [];
  const years = new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))]);
  for (const r of rows) {
    const b = r.birthday!;
    const m = b.slice(-5, -3);
    const d = b.slice(-2);
    const born = b.startsWith('--') ? null : Number(b.slice(0, 4));
    for (const y of years) {
      const leap = new Date(Date.UTC(y, 2, 0)).getUTCDate() === 29;
      const day = m === '02' && d === '29' && !leap ? '28' : d;
      const date = `${y}-${m}-${day}`;
      if (date < from || date > to) continue;
      const age = born && y > born ? y - born : null;
      const first = r.name.split(/\s+/)[0];
      out.push({
        id: `birthday:${r.id}:${date}`,
        source: 'birthday',
        personId: r.id,
        age,
        eventId: null,
        calendarId: 'birthdays',
        calendar: 'Birthdays',
        color: '',
        title: age ? `${first} turns ${age}` : `${first}’s birthday`,
        start: date,
        end: addDays(date, 1),
        allDay: true,
        location: null,
        area: null,
        recurrence: null,
        people: [{ id: r.id, name: r.name }],
      });
    }
  }
  return out;
}

/** Longest range one request can ask for, in days. */
const MAX_RANGE = 62;

/**
 * Your own events and every connected calendar's, for one day (?date=) or a range (?from=&to=,
 * inclusive). A connected calendar that fails is reported, not fatal.
 */
calendarApi.get('/events', async (c) => {
  const from = c.req.query('from') ? clientDate(c.req.query('from')) : clientDate(c.req.query('date'));
  let to = c.req.query('to') ? clientDate(c.req.query('to')) : from;
  if (to < from) return c.json({ error: 'That range ends before it starts. Check the dates.' }, 400);
  if (addDays(from, MAX_RANGE) < to) to = addDays(from, MAX_RANGE);
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);

  const list = await getCalendars();
  const seen = new Set<string>();
  const out: Occurrence[] = (await ownOccurrences(from, to)).filter((o) => days.some((d) => touchesDay(o, d)));
  const errors: { calendar: string; error: string }[] = [];
  await Promise.all(
    list.map(async (cal) => {
      try {
        const ics = await fetchIcs(cal.url);
        for (const e of eventsInRange(ics, cal.id, from, to)) {
          if (seen.has(`${cal.id}:${e.id}`)) continue;
          seen.add(`${cal.id}:${e.id}`);
          out.push({ ...e, source: 'calendar', eventId: null, color: cal.color, calendar: cal.name, area: null, recurrence: null, people: [] });
        }
      } catch (e) {
        errors.push({ calendar: cal.name, error: (e as Error).message });
      }
    }),
  );
  out.sort(byStart);
  // Birthdays only when asked (the Calendar page asks; Today's schedule doesn't), first among the all-day items.
  const birthdays = c.req.query('birthdays') === '1' ? await birthdaysBetween(from, to) : [];
  return c.json({ connected: list.length, events: [...birthdays, ...out].sort((a, b) => byStart(a as Occurrence, b as Occurrence)), errors });
});

/** Open the meeting note for a calendar event, making one the first time. */
calendarApi.post('/events/note', async (c) => {
  const body = z.object({ title: z.string().trim().min(1).max(300), start: z.string(), end: z.string(), allDay: z.boolean() }).parse(await c.req.json());
  const date = body.allDay ? body.start.slice(0, 10) : new Intl.DateTimeFormat('en-CA', { timeZone: appTz() }).format(new Date(body.start));
  if (!isDate(date)) return c.json({ error: 'That date doesn’t look right. Use one like 2026-12-05.' }, 400);
  const startTime = body.allDay ? null : clockIn(new Date(body.start));
  const endTime = body.allDay ? null : clockIn(new Date(body.end));
  const same = await db
    .select()
    .from(notes)
    .where(and(eq(notes.kind, 'meeting'), eq(notes.date, date), eq(notes.title, body.title)));
  const existing = same.find((n) => (n.startTime?.slice(0, 5) ?? null) === startTime);
  if (existing) return c.json({ id: existing.id });
  const [row] = await db.insert(notes).values({ kind: 'meeting', title: body.title, date, startTime, endTime, body: '' }).returning();
  return c.json({ id: row.id }, 201);
});
