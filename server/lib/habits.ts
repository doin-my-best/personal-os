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

export type HabitView = typeof habits.$inferSelect & {
  today: number;
  scheduledToday: boolean;
  week: { date: string; value: number; scheduled: boolean }[];
  streak: Streak;
};

/** Every habit (or only unarchived ones), with what's logged on `d`, the week ending on `d`, and streaks. */
export async function habitViews(d: string, { includeArchived = false } = {}): Promise<HabitView[]> {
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
  return rows.map((h) => {
    const mine = logs.filter((l) => l.habitId === h.id);
    const value = (date: string) => mine.find((l) => l.date === date)?.value ?? 0;
    const met = new Set(mine.filter((l) => l.value >= h.target).map((l) => l.date));
    return {
      ...h,
      today: value(d),
      scheduledToday: scheduledOn(h.days, d),
      week: week.map((date) => ({ date, value: value(date), scheduled: scheduledOn(h.days, date) })),
      streak: streakOf(met, h.days, d, from),
    };
  });
}
