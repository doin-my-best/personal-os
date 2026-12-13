import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { type EventRow, areas, eventPeople, events, people } from '../db/schema.js';
import { appTz, addDays, addMonths } from './dates.js';
import { advance } from './recurrence.js';

/**
 * One occurrence on the calendar, shaped the same whether it's your own event or one read from a
 * connected calendar, so Today and the Calendar page treat them alike.
 */
export type Occurrence = {
  /** Unique per occurrence: "<eventId>@<date>" for your own repeats. */
  id: string;
  source: 'own' | 'calendar';
  /** Your own event's id; null for connected calendars. */
  eventId: string | null;
  calendarId: string;
  calendar: string;
  color: string;
  title: string;
  /** ISO instants for timed events; YYYY-MM-DD dates (end exclusive) for all-day ones. */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  area: string | null;
  recurrence: string | null;
  people: { id: string; name: string }[];
};

/** Your own events with no area take this color. */
export const OWN_COLOR = '#1F6F5C';

/** Minutes the zone is ahead of UTC at a moment. */
function offsetMinutes(at: Date, tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** The instant a wall-clock time on a date happens in a time zone. */
export function instant(date: string, time: string, tz = appTz()): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let guess = wall;
  for (let i = 0; i < 2; i++) guess = wall - offsetMinutes(new Date(guess), tz) * 60_000;
  return new Date(guess);
}

/** How many days an event lasts, counting its first day as 0. */
const spanDays = (e: Pick<EventRow, 'date' | 'endDate'>) => {
  if (!e.endDate || e.endDate <= e.date) return 0;
  return Math.round((Date.parse(e.endDate) - Date.parse(e.date)) / 86_400_000);
};

/** The dates an event starts on between from and to (inclusive), repeats expanded. */
export function startDates(e: Pick<EventRow, 'date' | 'endDate' | 'recurrence' | 'until'>, from: string, to: string): string[] {
  const span = spanDays(e);
  // A multi-day event that started before the range still shows on its later days.
  const earliest = addDays(from, -span);
  if (!e.recurrence) return e.date >= earliest && e.date <= to ? [e.date] : [];
  const out: string[] = [];
  const last = e.until && e.until < to ? e.until : to;
  const anchored = e.recurrence === 'monthly' || e.recurrence === 'yearly';
  let d = e.date;
  for (let n = 0; d <= last && n < 5000; n++) {
    if (d >= earliest) out.push(d);
    // Monthly and yearly count from the first date, so the 31st stays the 31st where it can.
    d = anchored ? addMonths(e.date, (n + 1) * (e.recurrence === 'yearly' ? 12 : 1)) : advance(e.recurrence, d);
  }
  return out;
}

export function occurrence(e: EventRow, start: string, color: string, who: { id: string; name: string }[] = []): Occurrence {
  const endDate = addDays(start, spanDays(e));
  const allDay = !e.startTime;
  let s: string;
  let en: string;
  if (allDay) {
    s = start;
    en = addDays(endDate, 1);
  } else {
    const a = instant(start, e.startTime!);
    // No end time means a moment ("Leave for work at 6"): it ends where it starts.
    let b = e.endTime && !(e.endTime === e.startTime && endDate === start) ? instant(endDate, e.endTime) : a;
    if (b < a) b = new Date(a.getTime() + 30 * 60_000);
    s = a.toISOString();
    en = b.toISOString();
  }
  return {
    id: e.recurrence ? `${e.id}@${start}` : e.id,
    source: 'own',
    eventId: e.id,
    calendarId: 'own',
    calendar: 'Your calendar',
    color,
    title: e.title,
    start: s,
    end: en,
    allDay,
    location: e.location,
    area: e.area,
    recurrence: e.recurrence,
    people: who,
  };
}

/** Your own events that touch any day from `from` to `to`, as occurrences. */
export async function ownOccurrences(from: string, to: string): Promise<Occurrence[]> {
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        lte(events.date, to),
        // One-off events that reach into the range, and repeats that haven't ended before it.
        or(sql`coalesce(${events.endDate}, ${events.date}) >= ${from}::date`, and(isNotNull(events.recurrence), or(isNull(events.until), gte(events.until, from)))),
      ),
    )
    .orderBy(asc(events.date), asc(events.startTime));
  if (!rows.length) return [];
  const colors = new Map((await db.select({ id: areas.id, color: areas.color }).from(areas)).map((a) => [a.id, a.color]));
  const who = await db
    .select({ eventId: eventPeople.eventId, id: people.id, name: people.name })
    .from(eventPeople)
    .innerJoin(people, eq(eventPeople.personId, people.id))
    .where(inArray(eventPeople.eventId, rows.map((r) => r.id)));
  const out: Occurrence[] = [];
  for (const r of rows) {
    const color = (r.area && colors.get(r.area)) || OWN_COLOR;
    const ppl = who.filter((w) => w.eventId === r.id).map(({ id, name }) => ({ id, name }));
    for (const d of startDates(r, from, to)) out.push(occurrence(r, d, color, ppl));
  }
  return out;
}

/** Does an occurrence touch a given day (in the app's time zone)? */
export function touchesDay(o: Pick<Occurrence, 'start' | 'end' | 'allDay'>, date: string, tz = appTz()) {
  if (o.allDay) return o.start <= date && date < o.end;
  const from = instant(date, '00:00', tz).getTime();
  const to = instant(addDays(date, 1), '00:00', tz).getTime();
  // A moment has no length, so it counts from its own minute.
  return Math.max(Date.parse(o.end), Date.parse(o.start) + 1) > from && Date.parse(o.start) < to;
}

export const byStart = (a: Occurrence, b: Occurrence) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start);
