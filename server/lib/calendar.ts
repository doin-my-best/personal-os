import ICAL from 'ical.js';
import { APP_TZ, addDays } from './dates.js';

/**
 * Calendars come in as their private iCal links (Google Calendar: Settings → the calendar →
 * Integrate calendar → Secret address in iCal format). Read-only; fetched on demand and cached.
 */

export type CalEvent = {
  id: string;
  calendarId: string;
  title: string;
  /** ISO instants for timed events; YYYY-MM-DD dates (end exclusive) for all-day ones. */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
};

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

/** The instant a calendar day starts in a time zone. */
export function startOfDay(date: string, tz = APP_TZ): Date {
  const [y, m, d] = date.split('-').map(Number);
  let guess = Date.UTC(y, m - 1, d);
  for (let i = 0; i < 2; i++) guess = Date.UTC(y, m - 1, d) - offsetMinutes(new Date(guess), tz) * 60_000;
  return new Date(guess);
}

/** Hours and minutes ("13:30") of an instant in a time zone. */
export function clockIn(at: Date, tz = APP_TZ) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

/** Every occurrence (repeats expanded, moved and cancelled ones handled) that overlaps one day. */
export function eventsOnDay(ics: string, calendarId: string, date: string, tz = APP_TZ): CalEvent[] {
  const from = startOfDay(date, tz);
  const to = startOfDay(addDays(date, 1), tz);
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const z of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(z);

  // Repeating events and the single occurrences that were moved or changed.
  const series = new Map<string, ICAL.Event>();
  const changed: ICAL.Event[] = [];
  for (const v of root.getAllSubcomponents('vevent')) {
    const e = new ICAL.Event(v);
    if (e.isRecurrenceException()) changed.push(e);
    else series.set(e.uid, e);
  }
  for (const e of changed) {
    const master = series.get(e.uid);
    if (master) master.relateException(e);
    else series.set(`${e.uid}:${e.recurrenceId}`, e);
  }

  const out: CalEvent[] = [];
  const add = (id: string, start: ICAL.Time, end: ICAL.Time | null, item: ICAL.Event) => {
    const status = String(item.component.getFirstPropertyValue('status') ?? '').toUpperCase();
    if (status === 'CANCELLED') return;
    const title = item.summary?.trim() || 'Busy';
    const location = item.location?.trim() || null;
    if (start.isDate) {
      const s = start.toString().slice(0, 10);
      const e = end ? end.toString().slice(0, 10) : addDays(s, 1);
      if (s <= date && date < (e > s ? e : addDays(s, 1))) out.push({ id, calendarId, title, start: s, end: e > s ? e : addDays(s, 1), allDay: true, location });
      return;
    }
    const s = start.toJSDate();
    const e = end ? end.toJSDate() : new Date(s.getTime() + 30 * 60_000);
    if (e > from && s < to) out.push({ id, calendarId, title, start: s.toISOString(), end: e.toISOString(), allDay: false, location });
  };

  for (const [key, ev] of series) {
    if (!ev.isRecurring()) {
      add(key, ev.startDate, ev.endDate, ev);
      continue;
    }
    const it = ev.iterator();
    // Daily repeats for decades fit well inside this; it's only a guard against endless rules.
    for (let n = 0, next = it.next(); next && n < 40_000; n++, next = it.next()) {
      const occ = ev.getOccurrenceDetails(next);
      if (occ.startDate.isDate ? occ.startDate.toString() > date : occ.startDate.toJSDate() >= to) break;
      add(`${key}@${next.toString()}`, occ.startDate, occ.endDate, occ.item);
    }
  }
  return out.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
}

/* ---------- Fetching, with a short cache ---------- */

const FRESH_MS = 10 * 60_000;
const cache = new Map<string, { at: number; text: string }>();

export async function fetchIcs(url: string, force = false): Promise<string> {
  const hit = cache.get(url);
  if (!force && hit && Date.now() - hit.at < FRESH_MS) return hit.text;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'text/calendar' } });
  if (!res.ok) throw new Error(res.status === 404 ? 'The calendar link no longer works' : `The calendar returned an error (${res.status})`);
  const text = await res.text();
  if (text.length > 15_000_000) throw new Error('That calendar is too large');
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That link isn’t an iCal calendar');
  cache.set(url, { at: Date.now(), text });
  return text;
}

export function forget(url: string) {
  cache.delete(url);
}
