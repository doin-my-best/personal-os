import { useEffect, useRef, useState } from 'react';
import type { AreaShare, TimelineStyle } from './types';
import './timeline.css';

/**
 * The box a timeline style draws in. It sits inside the day line's track: its right edge is on the now-dot,
 * it's as wide as the line behind the dot, and it's BOX tall with the line through its middle (y = BOX / 2).
 * Styles may draw outside it (it doesn't clip); it never takes taps.
 */
export const BOX = 64;
export const MID = BOX / 2;

export function StyleBox({
  style,
  nowAt,
  progress,
  mix,
  still,
}: {
  style: TimelineStyle;
  /** Where the now-dot sits on the line, 0 to 1. */
  nowAt: number;
  progress: number;
  mix: AreaShare[];
  still: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // The line's width, measured once and on resize. How much of it sits behind the dot is worked out as it
  // draws, so a moving dot and its trail always land in the same frame.
  const [trackW, setTrackW] = useState(0);
  useEffect(() => {
    const track = ref.current?.parentElement;
    if (!track) return;
    const measure = () => setTrackW(track.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
  }, []);
  // How much line sits behind the dot, in px, so a style never draws past the start of the line.
  const room = Math.max(0, Math.round(trackW * nowAt));
  const View = style.Component;
  return (
    <div
      ref={ref}
      className={`tl-box tl-${style.id}${still ? ' still' : ''}`}
      style={{ right: `${((1 - nowAt) * 100).toFixed(3)}%`, width: room }}
      aria-hidden="true"
    >
      {room > 0 && <View progress={progress} mix={mix} room={room} still={still} />}
    </div>
  );
}

/** Spread a fixed number of slots across the mix, in proportion, interleaved so colors don't clump. */
export function colorSlots(mix: AreaShare[], n: number, fallback = 'var(--accent-text)'): string[] {
  if (!mix.length || n <= 0) return Array.from({ length: Math.max(0, n) }, () => fallback);
  const counts = mix.map((m) => Math.floor(m.share * n));
  let left = n - counts.reduce((a, b) => a + b, 0);
  // Hand out the remainder to the biggest fractional parts.
  const order = mix.map((m, i) => [m.share * n - counts[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) counts[order[k][1]]++;
  const out: string[] = [];
  const used = counts.map(() => 0);
  for (let s = 0; s < n; s++) {
    // Pick the color that's furthest behind its target share at this point.
    let best = 0;
    let gap = -Infinity;
    counts.forEach((c, i) => {
      const g = (c * (s + 1)) / n - used[i];
      if (used[i] < c && g > gap) {
        gap = g;
        best = i;
      }
    });
    used[best]++;
    out.push(mix[best].color);
  }
  return out;
}

/** A stable pseudo-random number in [0, 1) for slot i, so decorations don't jump around between renders. */
export const rand = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** In dark mode, area colors are lifted toward white a little so they read against the dark page. */
export function forTheme(hex: string, dark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark') {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!dark || !m) return hex;
  const n = parseInt(m[1], 16);
  const lift = (c: number) => Math.round(c + (255 - c) * 0.3);
  const [r, g, b] = [lift((n >> 16) & 255), lift((n >> 8) & 255), lift(n & 255)];
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
