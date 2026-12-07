import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { habitLogs, habits } from '../db/schema.js';

/* Habit schedules and streaks. Dates are YYYY-MM-DD in the app's time zone. */

export const EVERY_DAY = 127;

/** Day of the week for a date, Sunday = 0. */
export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** Whether a habit applies on a date, from its weekday bits (Sunday = 1 ... Saturday = 64). */
export const scheduledOn = (days: number, date: string) => ((days || EVERY_DAY) & (1 << weekday(date))) !== 0;

const shift = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export type Streak = {
  /** Scheduled days met in a row, ending today if today is met, otherwise yesterday's run still counts. */
  current: number;
  /** The longest run ever. */
  best: number;
  /** Today is a scheduled day, not met yet, and there's a run going to keep. */
  atRisk: boolean;
};

/**
 * Streaks count only scheduled days: a day the habit doesn't apply to neither adds to nor breaks a run.
 * Today, until it's met, doesn't break the run either; it just isn't counted yet.
 * `met` holds the dates the target was reached, `from` is the earliest date to look at.
 */
export function streakOf(met: Set<string>, days: number, today: string, from: string): Streak {
  // Current: walk back from today over scheduled days.
  let current = 0;
  let d = today;
  if (scheduledOn(days, d) && !met.has(d)) d = shift(d, -1);
  for (; d >= from; d = shift(d, -1)) {
    if (!scheduledOn(days, d)) continue;
    if (!met.has(d)) break;
    current++;
  }
  // Best: the longest run anywhere, in date order.
  let best = 0;
  let run = 0;
  for (let x = from; x <= today; x = shift(x, 1)) {
    if (!scheduledOn(days, x)) continue;
    if (met.has(x)) best = Math.max(best, ++run);
    else if (x !== today) run = 0;
  }
  const atRisk = scheduledOn(days, today) && !met.has(today) && current > 0;
  return { current, best: Math.max(best, current), atRisk };
}

/* ---------- A simple summary: this month, the last six months, and all time ---------- */

export type MonthShare = { month: string; done: number; scheduled: number };

export type Summary = {
  /** Scheduled days met so far this month, out of scheduled days so far (from when the habit began). */
  month: MonthShare;
  /** The last six months, oldest first, ending with this one. */
  months: MonthShare[];
  /** Every day the goal was met, ever. */
  allTime: number;
};

const monthOf = (date: string) => date.slice(0, 7);
const addMonths = (month: string, n: number) => {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const lastDayOf = (month: string) => shift(`${addMonths(month, 1)}-01`, -1);

/**
 * How a habit has gone month by month: of the days it was scheduled (counting from `since`, the first day it was
 * ever logged, so a habit started mid-month isn't held to the whole month), how many met the goal. Days after
 * today don't count yet.
 */
export function summaryOf(met: Set<string>, days: number, today: string, since: string, allTime: number): Summary {
  const share = (month: string): MonthShare => {
    let done = 0;
    let scheduled = 0;
    const start = `${month}-01` > since ? `${month}-01` : since;
    const end = lastDayOf(month) < today ? lastDayOf(month) : today;
    for (let d = start; d <= end; d = shift(d, 1)) {
      if (!scheduledOn(days, d)) continue;
      scheduled++;
      if (met.has(d)) done++;
    }
    return { month, done, scheduled };
  };
  const now = monthOf(today);
  const months = Array.from({ length: 6 }, (_, i) => share(addMonths(now, i - 5)));
  return { month: months[5], months, allTime };
}

/* ---------- Loading habits with today's value, the last 7 days, and streaks ---------- */


/** How far back streaks look. */
const HISTORY_DAYS = 400;

export type HabitDay = { date: string; value: number; scheduled: boolean };

export type HabitView = typeof habits.$inferSelect & {
  today: number;
  scheduledToday: boolean;
  week: HabitDay[];
  streak: Streak;
  summary: Summary;
  /** Only when asked for: the last `history` days, oldest first, ending on the date asked about. */
  history?: HabitDay[];
};

/** The most history the Habits page can ask for. */
export const MAX_HISTORY = HISTORY_DAYS;

/**
 * Every habit (or only unarchived ones), with what's logged on `d`, the week ending on `d`, and streaks.
 * With `history`, each habit also carries that many days of values, read from the same single query.
 */
export async function habitViews(d: string, { includeArchived = false, history = 0 } = {}): Promise<HabitView[]> {
  const rows = await db
    .select()
    .from(habits)
    .where(includeArchived ? undefined : eq(habits.archived, false))
    .orderBy(asc(habits.sort), asc(habits.name));
  if (!rows.length) return [];
  const from = shift(d, -HISTORY_DAYS);
  const logs = await db
    .select()
    .from(habitLogs)
    .where(and(gte(habitLogs.date, from), lte(habitLogs.date, d)));
  // All time: how many days met, and the first day ever logged (where a habit's months start counting).
  const totals = await db
    .select({ habitId: habitLogs.habitId, first: sql<string>`min(${habitLogs.date})`, met: sql<number>`count(*) filter (where ${habitLogs.value} >= ${habits.target})` })
    .from(habitLogs)
    .innerJoin(habits, eq(habits.id, habitLogs.habitId))
    .groupBy(habitLogs.habitId);
  const total = new Map(totals.map((t) => [t.habitId, { first: t.first, met: Number(t.met) }]));
  const week = Array.from({ length: 7 }, (_, i) => shift(d, i - 6));
  const span = Math.min(Math.max(0, Math.floor(history)), HISTORY_DAYS);
  const back = Array.from({ length: span }, (_, i) => shift(d, i - span + 1));
  const byHabit = new Map<string, Map<string, number>>();
  for (const l of logs) {
    const m = byHabit.get(l.habitId) ?? new Map<string, number>();
    m.set(l.date, l.value);
    byHabit.set(l.habitId, m);
  }
  return rows.map((h) => {
    const mine = byHabit.get(h.id) ?? new Map<string, number>();
    const value = (date: string) => mine.get(date) ?? 0;
    const met = new Set([...mine].filter(([, v]) => v >= h.target).map(([date]) => date));
    return {
      ...h,
      today: value(d),
      scheduledToday: scheduledOn(h.days, d),
      week: week.map((date) => ({ date, value: value(date), scheduled: scheduledOn(h.days, date) })),
      streak: streakOf(met, h.days, d, from),
      summary: summaryOf(met, h.days, d, total.get(h.id)?.first ?? d, total.get(h.id)?.met ?? 0),
      ...(span ? { history: back.map((date) => ({ date, value: value(date), scheduled: scheduledOn(h.days, date) })) } : {}),
    };
  });
}
