import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import ICAL from 'ical.js';
import { appTz, addDays } from './dates.js';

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
export function startOfDay(date: string, tz = appTz()): Date {
  const [y, m, d] = date.split('-').map(Number);
  let guess = Date.UTC(y, m - 1, d);
  for (let i = 0; i < 2; i++) guess = Date.UTC(y, m - 1, d) - offsetMinutes(new Date(guess), tz) * 60_000;
  return new Date(guess);
}

/** Hours and minutes ("13:30") of an instant in a time zone. */
export function clockIn(at: Date, tz = appTz()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

/** Every occurrence (repeats expanded, moved and cancelled ones handled) that overlaps one day. */
export function eventsOnDay(ics: string, calendarId: string, date: string, tz = appTz()): CalEvent[] {
  return eventsInRange(ics, calendarId, date, date, tz);
}

/** The last parsed calendar, by its text, so the same feed isn't parsed again for every request. */
const parsed = new Map<string, { text: string; root: ICAL.Component }>();
function parse(ics: string): ICAL.Component {
  for (const [, p] of parsed) if (p.text === ics) return p.root;
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const z of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(z);
  // A handful is plenty: they're for the few feeds being looked at right now.
  if (parsed.size >= 24) parsed.delete(parsed.keys().next().value!);
  parsed.set(`${Date.now()}:${Math.random()}`, { text: ics, root });
  return root;
}

/**
 * Every occurrence that overlaps the days from `first` to `last` (inclusive), reading the feed once for the
 * whole range rather than once a day.
 */
export function eventsInRange(ics: string, calendarId: string, first: string, last: string, tz = appTz()): CalEvent[] {
  const from = startOfDay(first, tz);
  const to = startOfDay(addDays(last, 1), tz);
  const date = first;
  const until = addDays(last, 1);
  const root = parse(ics);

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
      if (s < until && date < (e > s ? e : addDays(s, 1))) out.push({ id, calendarId, title, start: s, end: e > s ? e : addDays(s, 1), allDay: true, location });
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
      if (occ.startDate.isDate ? occ.startDate.toString().slice(0, 10) >= until : occ.startDate.toJSDate() >= to) break;
      add(`${key}@${next.toString()}`, occ.startDate, occ.endDate, occ.item);
    }
  }
  return out.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
}

/* ---------- Fetching, with a short cache ---------- */

const FRESH_MS = 10 * 60_000;
/** After Google says "too many requests", leave that calendar alone this long. */
const BACKOFF_MS = 5 * 60_000;
const cache = new Map<string, { at: number; text: string }>();
const resting = new Map<string, number>();

/** Google rate-limits busy cloud servers (HTTP 429). Callers can tell this apart from a bad link. */
export class RateLimited extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------- Only public addresses ---------- */

/** Addresses that belong to the server's own network, which a calendar link must never reach. */
export function privateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return privateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return true;
}

/** A calendar link may only point at a public https host. */
export async function checkPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== 'https:') throw new Error('Use the https calendar link');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error('That link points somewhere private');
  // Tests run without a network; they still check the literal addresses and names above.
  if (!isIP(host) && process.env.NODE_ENV === 'test') return url;
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('We couldn’t find that calendar’s website');
  if (addrs.some((a) => privateAddress(a.address))) throw new Error('That link points somewhere private');
  return url;
}

/** Fetch a public https address, checking each redirect along the way too. */
async function publicFetch(raw: string, init: RequestInit): Promise<Response> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    await checkPublicUrl(url);
    const res = await fetch(url, { ...init, redirect: 'manual' });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!next) return res;
    url = new URL(next, url).toString();
  }
  throw new Error('That calendar link redirects too many times');
}

async function download(url: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const res = await publicFetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'text/calendar, */*', 'User-Agent': 'Mozilla/5.0 (compatible; DoinMyBest/1.0; +https://doinmybest.com)' },
    });
    if ((res.status === 429 || res.status === 503) && attempt < 1) {
      const wait = Math.min(2, Number(res.headers.get('retry-after')) || 0) * 1000 || 1500;
      await sleep(wait);
      continue;
    }
    if (res.status === 429 || res.status === 503) throw new RateLimited('Google is limiting requests right now; it will retry shortly');
    if (!res.ok) throw new Error(res.status === 404 ? 'The calendar link no longer works' : `The calendar returned an error (${res.status})`);
    const text = await res.text();
    if (text.length > 15_000_000) throw new Error('That calendar is too large');
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That link isn’t an iCal calendar');
    return text;
  }
}

/** Keep the cache from growing forever: drop the stalest copies past this many feeds. */
const MAX_FEEDS = 200;
const refreshing = new Map<string, Promise<string>>();

/** One download per feed at a time, however many people or tabs ask at once. */
function refresh(url: string): Promise<string> {
  const running = refreshing.get(url);
  if (running) return running;
  const job = (async () => {
    try {
      const text = await download(url);
      cache.delete(url);
      cache.set(url, { at: Date.now(), text });
      if (cache.size > MAX_FEEDS) cache.delete(cache.keys().next().value!);
      resting.delete(url);
      return text;
    } catch (e) {
      if (e instanceof RateLimited) resting.set(url, Date.now() + BACKOFF_MS);
      throw e;
    } finally {
      refreshing.delete(url);
    }
  })();
  refreshing.set(url, job);
  return job;
}

/**
 * The calendar's text. A fresh copy comes straight from the cache. An older copy also comes straight back,
 * while a new one downloads in the background, so nobody waits on Google once a feed has loaded once.
 */
export async function fetchIcs(url: string, force = false): Promise<string> {
  const hit = cache.get(url);
  if (!force && hit && Date.now() - hit.at < FRESH_MS) return hit.text;
  const restUntil = resting.get(url) ?? 0;
  if (Date.now() < restUntil) {
    if (hit) return hit.text;
    throw new RateLimited('Google is limiting requests right now; it will retry shortly');
  }
  if (!force && hit) {
    refresh(url).catch(() => {});
    return hit.text;
  }
  return refresh(url);
}

export function forget(url: string) {
  cache.delete(url);
  resting.delete(url);
}
