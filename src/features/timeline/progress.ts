import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { STEP_WEIGHT, UNPLANNED_WEIGHT, progressOf, sharesOf } from '../../../server/lib/progress';
import { api, today } from '../../api';
import { useAreas } from '../../areas';
import { forTheme } from './TimelineLayer';
import type { AreaShare } from './types';

/** What GET /api/days/:date/progress returns. */
export type DayProgress = {
  progress: number;
  planned: number;
  credit: number;
  extra: number;
  done: number;
  work: number;
  mix: { id: string | null; color: string; share: number }[];
};

/** What the finish moment tells the day line about a check-off, so it can move before the server answers. */
export type DoneDetail = { area: string | null; planned: boolean; step: boolean };

/** Neutral color for work with no area (the same one the server uses). */
export const NO_AREA = '#9C9A92';

/** Nudge the cached numbers for one check-off, the same way the server would count it. */
export function bump(old: DayProgress, d: DoneDetail, colorOf: (id: string | null) => string): DayProgress {
  let { planned, credit, extra } = old;
  let weight = 1;
  if (d.step) {
    // Steps mostly count through their task; a small nudge until the server's count arrives.
    weight = STEP_WEIGHT;
    credit += UNPLANNED_WEIGHT * STEP_WEIGHT;
    extra += STEP_WEIGHT;
  } else if (d.planned) {
    if (planned === 0) planned = 1;
    credit += 1;
  } else {
    credit += UNPLANNED_WEIGHT;
    extra += 1;
  }
  const work = new Map<string | null, number>();
  for (const m of old.mix) work.set(m.id, m.share * old.work);
  work.set(d.area, (work.get(d.area) ?? 0) + weight);
  const { total, mix } = sharesOf(work);
  const parts = { planned, credit, extra };
  return {
    ...old,
    ...parts,
    progress: progressOf(parts),
    done: old.done + (d.step ? 0 : 1),
    work: total,
    mix: mix.map((m) => ({ id: m.id, color: old.mix.find((x) => x.id === m.id)?.color ?? colorOf(m.id), share: m.share })),
  };
}

/**
 * How far along today's plan is, and the area mix of the work: what every timeline style draws.
 * Moves the moment something is checked off; the server's count follows in the background refresh.
 */
export function useDayProgress(): { progress: number; mix: AreaShare[]; data?: DayProgress } {
  const d = today();
  const qc = useQueryClient();
  const areas = useAreas();
  const areasRef = useRef(areas);
  areasRef.current = areas;
  const { data } = useQuery<DayProgress>({
    queryKey: ['day-progress', d],
    queryFn: () => api(`/api/days/${d}/progress`),
    staleTime: 30_000,
  });
  useEffect(() => {
    const on = (e: Event) => {
      const det = (e as CustomEvent<DoneDetail | undefined>).detail;
      if (!det) return;
      const colorOf = (id: string | null) => (id ? (areasRef.current.get(id)?.color ?? NO_AREA) : NO_AREA);
      qc.setQueryData<DayProgress>(['day-progress', d], (old) => (old ? bump(old, det, colorOf) : old));
    };
    window.addEventListener('dmb:done', on);
    return () => window.removeEventListener('dmb:done', on);
  }, [qc, d]);
  return {
    data,
    progress: data?.progress ?? 0,
    mix: (data?.mix ?? []).map((m) => ({ id: m.id ?? 'none', color: forTheme(m.color), share: m.share })),
  };
}
