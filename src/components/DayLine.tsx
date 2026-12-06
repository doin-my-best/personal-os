import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, today } from '../api';
import { useAreas } from '../areas';
import './beads.css';

/** The line runs across the waking day: empty at 6 AM, full at midnight. */
const DAY_START = 6 * 60;
const DAY_END = 24 * 60;

function dayProgress(d: Date) {
  const minutes = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  return Math.min(1, Math.max(0, (minutes - DAY_START) / (DAY_END - DAY_START)));
}

/** The current time, refreshed on each new minute and whenever the app comes back to the foreground. */
function useNow() {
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

/** At most this many beads; older ones fold into a count. */
const MAX_BEADS = 24;

export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * One bead per action finished today, in its area's color, collected right behind the now-dot like an
 * abacus: the newest sits next to the dot. Tapping them lists what got done.
 */
function Beads({ nowAt }: { nowAt: number }) {
  const d = today();
  const { data } = useQuery<DoneDot[]>({ queryKey: ['done-dots', d], queryFn: () => api(`/api/days/${d}/done`), staleTime: 30_000 });
  const areas = useAreas();
  const [open, setOpen] = useState(false);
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
  if (!data?.length) return null;
  const shown = data.slice(-MAX_BEADS);
  const more = data.length - shown.length;
  const label = `${data.length} done today`;
  return (
    <button
      type="button"
      className="beads"
      style={{ right: `calc(${((1 - nowAt) * 100).toFixed(2)}% + 9px)`, ['--fit' as string]: `${(nowAt * 100).toFixed(2)}%` }}
      aria-label={`${label}: ${data.map((x) => x.title).join('; ')}`}
      aria-expanded={open}
      onClick={() => setOpen((o) => !o)}
      onBlur={() => setOpen(false)}
    >
      <span className="beads-row" aria-hidden="true">
        {more > 0 && <span className="beads-more">+{more}</span>}
        {shown.map((x) => (
          <span key={x.id} className="bead" style={{ ['--dot' as string]: x.area ? areas.color(x.area) : 'var(--text-3)' }} title={`${x.title}, ${clock(x.completedAt)}`} />
        ))}
      </span>
      {open && (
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

/** The hairline under every page title that fills with the accent color as the day goes, with beads collecting behind the dot as things get done. */
export function DayLine() {
  const now = useNow();
  const at = dayProgress(now);
  const pct = `${(at * 100).toFixed(2)}%`;
  // Each finish pulses the now-dot once; a new key restarts the animation.
  const [pulse, setPulse] = useState(0);
  useEffect(() => {
    const on = () => setPulse((n) => n + 1);
    window.addEventListener('dmb:done', on);
    return () => window.removeEventListener('dmb:done', on);
  }, []);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return (
    <div className="day-line">
      <div className="day-track">
        <div className="day-fill" style={{ width: pct }} aria-hidden="true" />
        <Beads nowAt={at} />
        <div key={pulse} className={`day-dot${pulse ? ' pulse' : ''}`} style={{ left: pct }} aria-hidden="true" />
      </div>
      <time className="day-time" dateTime={`${hh}:${mm}`}>
        {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
      </time>
    </div>
  );
}
