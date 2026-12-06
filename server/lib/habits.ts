import { and, asc, eq, gte, lte } from 'drizzle-orm';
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

/* ---------- Loading habits with today's value, the last 7 days, and streaks ---------- */


/** How far back streaks look. */
const HISTORY_DAYS = 400;

export type HabitDay = { date: string; value: number; scheduled: boolean };

export type HabitView = typeof habits.$inferSelect & {
  today: number;
  scheduledToday: boolean;
  week: HabitDay[];
  streak: Streak;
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
      ...(span ? { history: back.map((date) => ({ date, value: value(date), scheduled: scheduledOn(h.days, date) })) } : {}),
    };
  });
}
