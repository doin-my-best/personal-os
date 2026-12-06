import { useEffect, useState } from 'react';
import { useSettings } from '../../settings';
import { birds } from './styles/Birds';
import { bunting } from './styles/Bunting';
import { comet } from './styles/Comet';
import { fireflies } from './styles/Fireflies';
import { flame } from './styles/Flame';
import { garden } from './styles/Garden';
import { paperPlane } from './styles/PaperPlane';
import { plasma } from './styles/Plasma';
import { starlines } from './styles/Starlines';
import { tide } from './styles/Tide';
import type { TimelineStyle } from './types';

/** Every timeline style, in the order the picker shows them. */
export const STYLES: TimelineStyle[] = [comet, garden, fireflies, bunting, tide, paperPlane, birds, plasma, flame, starlines];

export const DEFAULT_STYLE = 'comet';

export const styleById = (id: string | undefined | null): TimelineStyle | null =>
  id === 'none' ? null : (STYLES.find((s) => s.id === id) ?? STYLES.find((s) => s.id === DEFAULT_STYLE) ?? null);

const KEY = 'pos-timeline';

/** The saved choice from last time, so the first paint already shows the right style. */
function cached(): { style: string; motion: 'on' | 'off' } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.style === 'string') return { style: v.style, motion: v.motion === 'off' ? 'off' : 'on' };
  } catch {
    /* no saved copy */
  }
  return { style: DEFAULT_STYLE, motion: 'on' };
}

/** True while the device asks for less motion. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** The chosen timeline style (null for a plain line) and whether it should hold still. */
export function useTimeline() {
  const { data } = useSettings();
  const reduced = useReducedMotion();
  const choice = data ? { style: data.timelineStyle ?? DEFAULT_STYLE, motion: data.timelineMotion ?? 'on' } : cached();
  useEffect(() => {
    if (!data) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(choice));
    } catch {
      /* private mode */
    }
  }, [data, choice.style, choice.motion]); // eslint-disable-line react-hooks/exhaustive-deps
  return { style: styleById(choice.style), id: choice.style, still: reduced || choice.motion === 'off', motion: choice.motion };
}
