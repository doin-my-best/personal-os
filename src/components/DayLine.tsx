import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, today } from '../api';
import { useAreas } from '../areas';
import './comet.css';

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

export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Longest a contrail can get, in px, and never longer than the line behind the dot. */
const MAX_TAIL = 240;
const H = 34;
const MID = H / 2;

/** How many got done in each area (no area counts as its own). */
const countBy = (items: DoneDot[]) => {
  const m = new Map<string, number>();
  for (const x of items) m.set(x.area ?? '', (m.get(x.area ?? '') ?? 0) + 1);
  return m;
};

/** A stable pseudo-random number from a string, so sparkles don't jump around on every render. */
function seeded(key: string, n: number) {
  let h = 2166136261 ^ n;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * The now-dot as a comet. Each area you've finished something in today leaves its own contrail behind the
 * dot, longer for the busier areas. The more you get done, the livelier it gets: the trails start to flow
 * at 3, sparkle at 6, and the dot glows at 10. Tap it to see what got done.
 */
function Comet({ nowAt }: { nowAt: number }) {
  const d = today();
  const { data } = useQuery<DoneDot[]>({ queryKey: ['done-dots', d], queryFn: () => api(`/api/days/${d}/done`), staleTime: 30_000 });
  const areas = useAreas();
  const [open, setOpen] = useState(false);
  const [room, setRoom] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);

  // How much line sits behind the dot, in px, so the tail never runs past the start.
  useEffect(() => {
    const track = ref.current?.parentElement;
    if (!track) return;
    const measure = () => setRoom(track.clientWidth * nowAt);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
  }, [nowAt, data?.length]);

  // The line goes quiet under the comet: its color fades to the plain track across the longest trail, so a
  // trail of any color shows against it. The track reads the length from --tail.
  const most = data?.length ? Math.max(...[...countBy(data).values()]) : 0;
  useEffect(() => {
    const track = ref.current?.parentElement;
    const host = track ?? document.querySelector<HTMLElement>('.day-track');
    if (!host) return;
    if (!most) {
      host.classList.remove('has-tail');
      return;
    }
    const tail = Math.min(Math.max(24, Math.min(MAX_TAIL, room - 8)), 26 + most * 24);
    host.style.setProperty('--tail', `${Math.round(tail)}px`);
    host.classList.add('has-tail');
    return () => host.classList.remove('has-tail');
  }, [most, room]);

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
  const total = data.length;
  const byArea = new Map<string, DoneDot[]>();
  for (const x of data) byArea.set(x.area ?? '', [...(byArea.get(x.area ?? '') ?? []), x]);
  const trails = [...byArea.entries()].sort((a, b) => b[1].length - a[1].length);
  const max = Math.max(24, Math.min(MAX_TAIL, room - 8));
  const W = Math.ceil(max) + 8;
  const color = (k: string) => (k ? areas.color(k) : 'var(--text-3)');
  const level = total >= 10 ? 'glow' : total >= 6 ? 'sparkle' : total >= 3 ? 'flow' : 'calm';
  const spread = 4.5;
  const label = `${total} done today`;

  return (
    <button
      ref={ref}
      type="button"
      className={`comet ${level}`}
      style={{ right: `${((1 - nowAt) * 100).toFixed(2)}%`, width: W }}
      aria-label={`${label}: ${data.map((x) => x.title).join('; ')}`}
      aria-expanded={open}
      onClick={() => setOpen((o) => !o)}
      onBlur={() => setOpen(false)}
    >
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          {trails.map(([k], i) => (
            // In user space: a straight trail has a zero-height box, which would leave a bounding-box gradient unpainted.
            <linearGradient
              key={k || 'none'}
              id={`comet-g${i}`}
              gradientUnits="userSpaceOnUse"
              x1={W - 4}
              x2={W - 4 - Math.min(max, 26 + trails[i][1].length * 24)}
              y1={MID}
              y2={MID}
            >
              <stop offset="0" stopColor={color(k)} stopOpacity="0.95" />
              <stop offset="1" stopColor={color(k)} stopOpacity="0" />
            </linearGradient>
          ))}
          {/* A thin gap in the page color around each trail, fading with it, so a trail never melts into the line. */}
          <linearGradient id="comet-halo" gradientUnits="userSpaceOnUse" x1={W - 4} x2={W - 4 - max} y1={MID} y2={MID}>
            <stop offset="0" style={{ stopColor: 'var(--bg)' }} stopOpacity="1" />
            <stop offset="0.85" style={{ stopColor: 'var(--bg)' }} stopOpacity="0" />
          </linearGradient>
        </defs>
        {trails.map(([k, items], j) => {
          // Every trail sits just off the line (busiest just above, then below, and on outward), so none can
          // hide in a line of the same color.
          const off = (j % 2 ? 1 : -1) * (Math.floor(j / 2) + 0.75) * spread * 1.6;
          const len = Math.min(max, 26 + items.length * 24);
          const end = W - 4;
          const start = end - len;
          const w = Math.min(3.4, 1.5 + items.length * 0.3);
          return (
            <g key={k || 'none'}>
              <path
                className="comet-halo"
                d={`M${start} ${MID + off} C${end - len * 0.45} ${MID + off} ${end - len * 0.2} ${MID + off * 0.35} ${end} ${MID}`}
                fill="none"
                stroke="url(#comet-halo)"
                strokeWidth={w + 3}
                strokeLinecap="round"
              />
              <path
                className="comet-trail"
                d={`M${start} ${MID + off} C${end - len * 0.45} ${MID + off} ${end - len * 0.2} ${MID + off * 0.35} ${end} ${MID}`}
                fill="none"
                stroke={`url(#comet-g${j})`}
                strokeWidth={w}
                strokeLinecap="round"
                style={{ animationDuration: `${Math.max(0.5, 1.4 - total * 0.06)}s` }}
              />
              {level !== 'calm' &&
                level !== 'flow' &&
                items.slice(0, 4).map((x, i) => {
                  const t = seeded(x.id, i);
                  return (
                    <circle
                      key={x.id}
                      className="comet-spark"
                      cx={end - len * (0.2 + t * 0.7)}
                      cy={MID + off * (0.3 + t * 0.7) + (seeded(x.id, i + 7) * 4 - 2)}
                      r={1.1}
                      fill={color(k)}
                      style={{ animationDelay: `${(seeded(x.id, i + 3) * 1.6).toFixed(2)}s` }}
                    />
                  );
                })}
            </g>
          );
        })}
      </svg>
      {open && (
        <span className={`done-tip${nowAt > 0.5 ? ' left' : ''}`} role="status">
          <span className="done-tip-h">{label}</span>
          {[...data].reverse().map((x) => (
            <span key={x.id}>
              <span className="done-tip-t">
                <i style={{ background: color(x.area ?? '') }} />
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

/** The hairline under every page title that fills with the accent color as the day goes, with a comet tail behind the dot as things get done. */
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
        <Comet nowAt={at} />
        <div key={pulse} className={`day-dot${pulse ? ' pulse' : ''}`} style={{ left: pct }} aria-hidden="true" />
      </div>
      {/* The weekday rides with the time, now that Today's header shows the app's name instead. */}
      <time className="day-time" dateTime={`${hh}:${mm}`}>
        <span className="day-wd">{now.toLocaleDateString([], { weekday: 'short' })}</span>
        {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
      </time>
    </div>
  );
}
