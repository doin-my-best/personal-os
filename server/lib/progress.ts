/*
 * How far along today is, for the day line's timeline styles. Shared by the server (which counts) and the
 * app (which nudges the number the moment something is checked off, before the server answers).
 *
 * It measures the day's plan, never individual check-offs, so the picture is the same whether the work was
 * split into ten small tasks or kept as one big one, and whether it was checked off all at once or bit by bit.
 */

/** Work done toward today's plan, as counts the app can adjust on the spot. */
export type ProgressParts = {
  /** Tasks planned for today: still open and due today, plus those done today that were due today. */
  planned: number;
  /** Credit toward the plan: planned tasks done count fully; steps done on an open planned task count partly;
   *  tasks done today that weren't planned add a half each. */
  credit: number;
  /** For a day with no plan: unplanned tasks done today (steps count a quarter each). */
  extra: number;
};

/** Planned days: the share of the plan done (never past full). No plan: a soft curve, so a few reads as some
 *  and a lot approaches full without overflowing. */
export function progressOf(x: ProgressParts) {
  if (x.planned > 0) return Math.min(1, Math.max(0, x.credit / x.planned));
  return x.extra > 0 ? 1 - Math.exp(-x.extra / 4) : 0;
}

/** Weight of a finished step, relative to a finished task. */
export const STEP_WEIGHT = 0.25;
/** Weight of a finished unplanned task toward a day that has a plan. */
export const UNPLANNED_WEIGHT = 0.5;
/** An open task's steps can carry it at most this far before the task itself is checked off. */
export const STEP_CAP = 0.8;

/** At most this many areas in the mix; the rest are folded out and the shares re-normalized. */
export const MIX_MAX = 4;

/** Turn per-area work into shares that sum to 1, biggest first, at most MIX_MAX of them. */
export function sharesOf(work: Map<string | null, number>) {
  const sorted = [...work.entries()].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, MIX_MAX);
  const total = sorted.reduce((s, [, w]) => s + w, 0);
  return { total, mix: total ? sorted.map(([id, w]) => ({ id, share: w / total })) : [] };
}
