import { fmtDate } from '../lib/clock';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, today, useSaving } from '../api';
import { useAreas } from '../areas';
import { dayFraction, useDaySpan, useSettings } from '../settings';
import { FIGURE_OFFSET, FIGURE_ROOM, FigureCanvas, isFigure } from '../features/looks/figures';
import { useDayProgress } from '../features/timeline/progress';
import { useTimeline } from '../features/timeline/registry';
import { StyleBox } from '../features/timeline/TimelineLayer';

/* The line runs across your day, from the start and end set in Settings (6 AM to midnight unless changed):
   empty before the day starts, full once it ends. */

/** The current time, refreshed on each new minute and whenever the app comes back to the foreground. */
export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, 60_000 - (Date.now() % 60_000) + 50);
    };
    schedule();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      setNow(new Date());
      schedule();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}

export type DoneDot = { id: string; title: string; area: string | null; completedAt: string };

export const clock = (iso: string) => fmtDate(new Date(iso), { full: true });

/** Tap the now-dot to see what got done today. */
function DoneTip({ nowAt }: { nowAt: number }) {
  const d = today();
  const [open, setOpen] = useState(false);
  const areas = useAreas();
  const { data } = useQuery<DoneDot[]>({ queryKey: ['done-dots', d], queryFn: () => api(`/api/days/${d}/done`), staleTime: 30_000, enabled: open });
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const t = window.setTimeout(close, 5000);
    window.addEventListener('scroll', close, { passive: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener('scroll', close);
    };
  }, [open]);
  const n = data?.length ?? 0;
  const label = n ? `${n} done today` : 'Nothing done yet today';
  return (
    <button
      type="button"
      className="tl-hit"
      style={{ left: `${(nowAt * 100).toFixed(3)}%` }}
      aria-label="What got done today"
      aria-expanded={open}
      onClick={() => setOpen((o) => !o)}
      onBlur={() => setOpen(false)}
    >
      {open && data && (
        <span className={`done-tip${nowAt > 0.5 ? ' left' : ''}`} role="status">
          <span className="done-tip-h">{label}</span>
          {[...data].reverse().map((x) => (
            <span key={x.id}>
              <span className="done-tip-t">
                <i style={{ background: x.area ? areas.color(x.area) : 'var(--text-3)' }} />
                {x.title}
              </span>
              <span className="done-tip-c">{clock(x.completedAt)}</span>
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/**
 * The hairline under every page title that fills with the accent color as the day goes. Behind the dot,
 * the chosen timeline style shows how much of today's plan is done (Settings → Appearance → Timeline).
 */
/** Whether a day line has already been on screen this visit; later pages skip the fade-in. */
let shown = false;

export function DayLine() {
  const now = useNow();
  const [settled] = useState(() => shown);
  const [phase] = useState(() => `${(-performance.now() / 1000).toFixed(3)}s`);
  useEffect(() => {
    shown = true;
  }, []);
  const saving = useSaving();
  const tl = useTimeline();
  const { progress, mix } = useDayProgress();
  const span = useDaySpan();
  const at = dayFraction(now, span.start, span.end);
  const pct = `${(at * 100).toFixed(2)}%`;
  // Each finish pulses the now-dot once; a new key restarts the animation.
  const [pulse, setPulse] = useState(0);
  useEffect(() => {
    const on = () => setPulse((n) => n + 1);
    window.addEventListener('dmb:done', on);
    return () => window.removeEventListener('dmb:done', on);
  }, []);
  // A figure (a little animated person) stands in for the dot and needs room above the line.
  const { data: settings } = useSettings();
  const dotStyle = settings?.dotStyle ?? (typeof document !== 'undefined' ? document.documentElement.dataset.dot : undefined);
  const figure = isFigure(dotStyle) ? dotStyle : null;
  const above = Math.max(tl.style?.above ?? 0, figure ? FIGURE_ROOM : 0);
  const below = tl.style?.below ?? 0;
  return (
    // The style's extra room above and below the line, so it never crowds the title or the page.
    <div
      className={`day-line${figure ? ' has-figure' : ''}${settled ? ' settled' : ''}`}
      style={{ ['--tl-phase' as string]: phase, ...(above || below ? { paddingTop: above, paddingBottom: below } : {}) }}
    >
      <div className="day-track">
        <div className="day-fill" style={{ width: pct }} aria-hidden="true" />
        {tl.style && <StyleBox style={tl.style} nowAt={at} progress={progress} mix={mix} still={tl.still} />}
        <DoneTip nowAt={at} />
        {figure ? (
          <FigureCanvas id={figure} still={tl.still} className="day-figure" style={{ left: pct, marginLeft: FIGURE_OFFSET.left, marginTop: FIGURE_OFFSET.top }} />
        ) : (
          <div key={pulse} className={`day-dot${pulse ? ' pulse' : ''}`} style={{ left: pct }} aria-hidden="true" />
        )}
      </div>
      {/* The weekday and time at the end of the line; a change that's been waiting a while (a weak signal) shows here instead, quietly, until it's saved. */}
      {saving ? (
        <span className="day-time day-saving" role="status">
          Saving…
        </span>
      ) : (
        <time className="day-time" dateTime={`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`}>
          <span className="day-wd">{now.toLocaleDateString([], { weekday: 'short' })}</span>
          {fmtDate(now, { full: true })}
        </time>
      )}
    </div>
  );
}
