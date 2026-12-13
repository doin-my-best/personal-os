import { and, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { db } from '../db/client.js';
import { areas, habitLogs, habits, notes, tasks } from '../db/schema.js';
import { appTz, addDays, isDate, todayIn, weekday } from '../lib/dates.js';
import { ownOccurrences } from '../lib/events.js';
import { markRecapRead } from '../lib/messages.js';
import { getSetting, setSetting } from '../lib/settings.js';

export const recapApi = new Hono();

/** The weekly recap arrives on this weekday (0 = Sunday) at this hour, in the app's time zone. */
export async function recapSchedule() {
  return {
    recapDay: await getSetting<number>('recapDay', 0),
    recapHour: await getSetting<number>('recapHour', 18),
    recapSeen: await getSetting<string | null>('recapSeen', null),
  };
}

/** The first date on or after d that falls on the given weekday. */
export function weekEndFor(d: string, day: number) {
  return addDays(d, (day - weekday(d) + 7) % 7);
}

/** The hour now in the app's time zone. */
export function hourIn(tz = appTz()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
}

/** The end of the most recent week whose recap has arrived: today once the hour has come, otherwise the last one before. */
export function lastReady(today: string, hour: number, day: number, at: number) {
  if (weekday(today) === day && hour >= at) return today;
  const back = (weekday(today) - day + 7) % 7 || 7;
  return addDays(today, -back);
}

/** Words in a note body, with outline and markdown marks and link syntax left out. */
export function countWords(body: string) {
  const text = body
    .replace(/\[\[(?:[a-z]+:[0-9a-f-]{36}\|)?([^\]|]*)(?:\|[^\]]*)?\]\]/gi, ' $1 ')
    .replace(/\]\([^)]*\)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/gm, ' ')
    .replace(/[#>*_`~[\]]/g, ' ');
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;
}

const parent = alias(tasks, 'parent');
// Built per call: the zone belongs to whoever the recap is for.
const local = () => sql`(${tasks.completedAt} at time zone ${appTz()})`;
const localDate = () => sql<string>`to_char(${local()}::date, 'YYYY-MM-DD')`;
const doneBetween = (from: string, to: string) =>
  and(eq(tasks.status, 'done'), sql`${local()}::date between ${from}::date and ${to}::date`);

async function doneCount(from: string, to: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(doneBetween(from, to));
  return Number(r?.n ?? 0);
}

/** Everything the recap shows for one week, ending on `weekEnd` (or today, if the week isn't over). */
export async function recapFor(weekEnd: string, today = todayIn()) {
  const start = addDays(weekEnd, -6);
  const end = weekEnd < today ? weekEnd : today;
  const partial = end < weekEnd;
  const prevStart = addDays(start, -7);
  const prevEnd = addDays(end, -7);

  const [week, prevWeek, month, year] = await Promise.all([
    doneCount(start, end),
    doneCount(prevStart, prevEnd),
    doneCount(`${end.slice(0, 8)}01`, end),
    doneCount(`${end.slice(0, 4)}-01-01`, end),
  ]);

  // Per day, per area, and per hour, from one pass over the week's finished actions.
  const rows = await db
    .select({
      date: localDate(),
      hour: sql<number>`extract(hour from ${local()})::int`,
      area: sql<string | null>`coalesce(${tasks.area}, ${parent.area})`,
    })
    .from(tasks)
    .leftJoin(parent, eq(tasks.parentId, parent.id))
    .where(doneBetween(start, end));

  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), done: 0 }));
  const byArea = new Map<string, number>();
  const byHour = new Map<number, number>();
  for (const r of rows) {
    const d = days.find((x) => x.date === r.date);
    if (d) d.done++;
    if (r.area) byArea.set(r.area, (byArea.get(r.area) ?? 0) + 1);
    byHour.set(Number(r.hour), (byHour.get(Number(r.hour)) ?? 0) + 1);
  }
  const unfiled = rows.filter((r) => !r.area).length;
  const areaRows = byArea.size ? await db.select().from(areas).where(inArray(areas.id, [...byArea.keys()])) : [];
  const areaStats = areaRows
    .map((a) => ({ id: a.id, name: a.name, color: a.color, icon: a.icon, done: byArea.get(a.id) ?? 0 }))
    .sort((a, b) => b.done - a.done || a.name.localeCompare(b.name));
  const busiest = days.reduce<{ date: string; done: number } | null>((best, d) => (d.done && (!best || d.done > best.done) ? d : best), null);
  const peakHour = [...byHour.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;

  // Your own events that happened this week, and who you saw.
  const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: appTz(), year: 'numeric', month: '2-digit', day: '2-digit' });
  const occ = (await ownOccurrences(start, end)).filter((o) => {
    const day = o.allDay ? o.start.slice(0, 10) : dayOf.format(new Date(o.start));
    return day >= start && day <= end;
  });
  const seen = new Map<string, { id: string; name: string; times: number }>();
  for (const o of occ) for (const p of o.people) seen.set(p.id, { ...p, times: (seen.get(p.id)?.times ?? 0) + 1 });
  const people = [...seen.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));

  // Notes started this week, and words written in them plus the week's daily notes.
  const created = sql`(${notes.createdAt} at time zone ${appTz()})::date between ${start}::date and ${end}::date`;
  const written = await db
    .select({ kind: notes.kind, body: notes.body, isNew: sql<boolean>`${created}` })
    .from(notes)
    .where(sql`(${notes.kind} = 'daily' and ${notes.date} between ${start} and ${end}) or (${notes.kind} <> 'daily' and ${created})`);
  const notesCreated = written.filter((n) => n.kind !== 'daily' && n.isNew).length;
  const words = written.reduce((n, x) => n + countWords(x.body), 0);

  // Habits: how many days of the week each one was met.
  const hs = await db.select().from(habits).where(eq(habits.archived, false)).orderBy(habits.sort);
  const logs = hs.length
    ? await db
        .select()
        .from(habitLogs)
        .where(and(inArray(habitLogs.habitId, hs.map((h) => h.id)), sql`${habitLogs.date} between ${start} and ${end}`))
    : [];
  const habitStats = hs
    .map((h) => ({ id: h.id, name: h.name, met: logs.filter((l) => l.habitId === h.id && l.value >= h.target).length }))
    .filter((h) => h.met > 0);

  return {
    start,
    end,
    weekEnd,
    partial,
    done: { week, prevWeek, month, year },
    days,
    areas: areaStats,
    unfiled,
    busiest,
    peakHour,
    events: { count: occ.length, people },
    notes: { created: notesCreated, words },
    habits: habitStats,
    dayCount: days.filter((d) => d.date <= end).length,
  };
}

recapApi.get('/recap/settings', async (c) => {
  const s = await recapSchedule();
  const ready = lastReady(todayIn(), hourIn(), s.recapDay, s.recapHour);
  // "Your recap is ready" only for a whole week this account was around for (the same rule as its message).
  const since = (await getSetting<string | null>('messagesSince', null)) ?? todayIn();
  const theirs = addDays(ready, -6) >= since;
  return c.json({ ...s, ready, unseen: theirs && s.recapSeen !== ready });
});

recapApi.patch('/recap/settings', async (c) => {
  const body = z
    .object({
      recapDay: z.number().int().min(0).max(6).optional(),
      recapHour: z.number().int().min(0).max(23).optional(),
      recapSeen: z.string().refine(isDate).optional(),
    })
    .parse(await c.req.json());
  for (const [k, v] of Object.entries(body)) await setSetting(k, v);
  if (body.recapSeen) await markRecapRead(db, body.recapSeen);
  return c.json({ ok: true });
});

/** ?week=YYYY-MM-DD names any date in the week; it defaults to this week, so far. */
recapApi.get('/recap', async (c) => {
  const q = c.req.query('week');
  if (q !== undefined && !isDate(q)) throw new HTTPException(400, { message: 'Use a date like 2026-12-06' });
  const { recapDay } = await recapSchedule();
  const today = todayIn();
  return c.json(await recapFor(weekEndFor(q ?? today, recapDay), today));
});
