import { currentTz } from '../db/tenant.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDate(s: unknown): s is string {
  return typeof s === 'string' && DATE_RE.test(s);
}

function toUTC(d: string): Date {
  return new Date(`${d}T00:00:00Z`);
}

function fromUTC(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const x = toUTC(d);
  x.setUTCDate(x.getUTCDate() + n);
  return fromUTC(x);
}

export function addMonths(d: string, n: number): string {
  const x = toUTC(d);
  const day = x.getUTCDate();
  x.setUTCDate(1);
  x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last));
  return fromUTC(x);
}

/** 0 = Sunday */
export function weekday(d: string): number {
  return toUTC(d).getUTCDay();
}

/** The zone for anyone who hasn't picked one: the server's setting, or Eastern. */
export const DEFAULT_TZ = process.env.APP_TZ || 'America/New_York';

/** The time zone of whoever the app is working for right now (their own setting), or the default. */
export const appTz = () => currentTz() ?? DEFAULT_TZ;

export function todayIn(tz = appTz()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );
}

/** The calendar date a moment falls on, in the app time zone. */
export function dayOf(at: Date, tz = appTz()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** The date the client says it is (so "today" follows the device), falling back to the person's time zone. */
export function clientDate(q: string | undefined): string {
  return isDate(q) ? q : todayIn();
}
