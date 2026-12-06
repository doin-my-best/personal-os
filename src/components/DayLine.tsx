import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, today } from '../api';
import { useAreas } from '../areas';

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

/** Dots closer together than this (as a share of the line) merge into one. About 8px on a laptop line. */
const MERGE = 0.012;
/** Dots this close to the now-dot step back so they never cover it. */
const CLEAR = 0.014;

type Cluster = { at: number; items: DoneDot[] };

/** Group nearby finishes so a busy hour reads as one fuller dot instead of a smudge. */
export function clusterDots(dots: DoneDot[], nowAt: number): Cluster[] {
  const out: Cluster[] = [];
  for (const d of dots) {
    const at = dayProgress(new Date(d.completedAt));
    const last = out[out.length - 1];
    if (last && at - last.at < MERGE) last.items.push(d);
    else out.push({ at, items: [d] });
  }
  for (const c of out) if (nowAt - c.at < CLEAR && c.at <= nowAt) c.at = Math.max(0, nowAt - CLEAR);
  return out;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** One dot per action finished today, in its area's color, at the time it was finished. */
function DoneDots({ nowAt }: { nowAt: number }) {
  const d = today();
  const { data } = useQuery<DoneDot[]>({ queryKey: ['done-dots', d], queryFn: () => api(`/api/days/${d}/done`), staleTime: 30_000 });
  const areas = useAreas();
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (open === null) return;
    const close = () => setOpen(null);
    const t = window.setTimeout(close, 4000);
    window.addEventListener('scroll', close, { passive: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener('scroll', close);
    };
  }, [open]);
  if (!data?.length) return null;
  const clusters = clusterDots(data, nowAt);
  return (
    <div className="done-dots">
      {clusters.map((c, i) => {
        const latest = c.items[c.items.length - 1];
        const label = c.items.map((x) => `${x.title}, ${clock(x.completedAt)}`).join('\n');
        const pct = `${(c.at * 100).toFixed(2)}%`;
        return (
          <button
            key={latest.id}
            type="button"
            className={`done-dot${c.items.length > 1 ? ' many' : ''}`}
            style={{ left: pct, ['--dot' as string]: latest.area ? areas.color(latest.area) : 'var(--text-3)' }}
            title={label}
            aria-label={c.items.length > 1 ? `${c.items.length} done: ${label.replace(/\n/g, '; ')}` : `Done: ${label}`}
            onClick={() => setOpen(open === i ? null : i)}
            onBlur={() => setOpen(null)}
          >
            <span className="done-dot-mark" />
            {open === i && (
              <span className={`done-tip${c.at > 0.6 ? ' left' : ''}`} role="status">
                {c.items.map((x) => (
                  <span key={x.id}>
                    <span className="done-tip-t">{x.title}</span>
                    <span className="done-tip-c">{clock(x.completedAt)}</span>
                  </span>
                ))}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The hairline under every page title that fills with the accent color as the day goes, and with dots as things get done. */
export function DayLine() {
  const now = useNow();
  const at = dayProgress(now);
  const pct = `${(at * 100).toFixed(2)}%`;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return (
    <div className="day-line">
      <div className="day-track">
        <div className="day-fill" style={{ width: pct }} aria-hidden="true" />
        <DoneDots nowAt={at} />
        <div className="day-dot" style={{ left: pct }} aria-hidden="true" />
      </div>
      <time className="day-time" dateTime={`${hh}:${mm}`}>
        {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
      </time>
    </div>
  );
}
