import type { QueryClient } from '@tanstack/react-query';
import type { Item } from '../api';
import './finish.css';
import { getPrefs, reducedMotion as stillPref } from '../lib/prefs';
import { soundForDone } from '../lib/sound';
import type { FinishStyle } from '../settings';
import { FINISH_BUZZ } from './looks/finishIds';

/** How long the celebration shows before the row tucks away: the pop, a short hold, then the collapse. */
const HOLD_MS = 550;
const COLLAPSE_MS = 260;
/** With reduced motion there's no pop or collapse, just the filled check for a moment. */
const STILL_MS = 320;

/** Still when motion is reduced (by the device or in Settings), or when the finish moment is switched off. */
export const reducedMotion = () => stillPref() || !getPrefs().finish;

/** Time to wait before the finished row may leave its list. */
export const finishDelay = () => (reducedMotion() ? STILL_MS : HOLD_MS + COLLAPSE_MS);

/** A short buzz where the browser allows it. iOS Safari has no vibration API, so there it quietly does nothing. */
export function buzz(pattern: number | number[] = 10) {
  if (!getPrefs().haptics) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not supported */
  }
}

/** The buzz that goes with your finish moment, so each one feels a little different in the hand. */
export const finishBuzz = () => buzz(FINISH_BUZZ[(document.documentElement.dataset.finish as FinishStyle) ?? 'pop'] ?? 10);

/** What got done, for the day line: its area, whether it was on today's plan, and whether it's a step. */
export type DoneInfo = { area: string | null; planned: boolean; step: boolean; clearedToday?: boolean };

/** Tells the day line something just got done, so the now-dot can pulse and the timeline can move at once. */
export const announceDone = (info?: DoneInfo) => {
  if (info && !info.step) soundForDone(!!info.clearedToday);
  window.dispatchEvent(new CustomEvent('dmb:done', { detail: info }));
};

/** A step has no area of its own: use its parent's, found in whatever lists are already loaded. */
export function areaOf(qc: QueryClient, item: Item): string | null {
  if (item.area || !item.parentId) return item.area;
  for (const [, data] of qc.getQueriesData<unknown>({})) {
    const found = findTask(data, item.parentId, 0);
    if (found) return found;
  }
  return null;
}

function findTask(data: unknown, id: string, depth: number): string | null {
  if (!data || typeof data !== 'object' || depth > 3) return null;
  if (Array.isArray(data)) {
    for (const x of data) {
      const f = findTask(x, id, depth + 1);
      if (f) return f;
    }
    return null;
  }
  const o = data as Record<string, unknown>;
  if (o.id === id && typeof o.area === 'string') return o.area;
  for (const v of Object.values(o)) {
    if (v && typeof v === 'object') {
      const f = findTask(v, id, depth + 1);
      if (f) return f;
    }
  }
  return null;
}
