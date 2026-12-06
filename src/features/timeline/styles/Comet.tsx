import { useEffect, useId, useRef } from 'react';
import { MID, rand } from '../TimelineLayer';
import type { StyleProps, TimelineStyle } from '../types';

/** Longest a contrail can get, in px (and never longer than the line behind the dot). */
const MAX_TAIL = 240;

/**
 * Contrails behind the dot, one per area in the mix, longer for the bigger shares. The more of the plan is
 * done, the longer and livelier they get: they flow from about a third of the way, sparkle past two thirds,
 * and the dot glows when the plan is done. The trails hug the line, each just off it so none can hide in it.
 */
function CometView({ progress: p, mix, room }: StyleProps) {
  const uid = useId().replace(/:/g, '');
  const ref = useRef<SVGSVGElement>(null);
  const max = Math.max(24, Math.min(MAX_TAIL, room - 8));
  const trails = mix.map((m) => ({ ...m, len: Math.min(max, 18 + p * (max - 18) * (0.55 + 0.45 * m.share)) }));
  const longest = p > 0 && trails.length ? Math.max(...trails.map((t) => t.len)) : 0;

  // The line goes quiet under the comet: its color fades to the plain track across the longest trail, so a
  // trail of any color shows against it.
  useEffect(() => {
    const track = ref.current?.closest<HTMLElement>('.day-track, .tl-tile-track');
    if (!track) return;
    if (!longest) {
      track.classList.remove('has-tail');
      return;
    }
    track.style.setProperty('--tail', `${Math.round(longest)}px`);
    track.classList.add('has-tail');
    return () => track.classList.remove('has-tail');
  }, [longest]);

  const W = room;
  const end = W - 4;
  const level = p >= 1 ? 'glow' : p >= 0.65 ? 'sparkle' : p >= 0.35 ? 'flow' : 'calm';
  return (
    <svg ref={ref} className={`tl-comet ${level}`} width={W} height={2 * MID} viewBox={`0 0 ${W} ${2 * MID}`}>
      {longest > 0 && (
        <>
          <defs>
            {trails.map((t, i) => (
              // In user space: a straight trail has a zero-height box, which would leave a bounding-box gradient unpainted.
              <linearGradient key={t.id} id={`${uid}-g${i}`} gradientUnits="userSpaceOnUse" x1={end} x2={end - t.len} y1={MID} y2={MID}>
                <stop offset="0" stopColor={t.color} stopOpacity="0.95" />
                <stop offset="1" stopColor={t.color} stopOpacity="0" />
              </linearGradient>
            ))}
            {/* A thin gap in the page color around each trail, fading with it, so a trail never melts into the line. */}
            <linearGradient id={`${uid}-halo`} gradientUnits="userSpaceOnUse" x1={end} x2={end - max} y1={MID} y2={MID}>
              <stop offset="0" style={{ stopColor: 'var(--bg)' }} stopOpacity="1" />
              <stop offset="0.85" style={{ stopColor: 'var(--bg)' }} stopOpacity="0" />
            </linearGradient>
          </defs>
          {trails.map((t, j) => {
            // Just off the line: the biggest share just above, then just below, then a step further out.
            const off = (j % 2 ? 1 : -1) * (Math.floor(j / 2) + 1) * 3.2;
            const start = end - t.len;
            const w = 1.3 + t.share * 1.3 + p * 0.5;
            const d = `M${start} ${MID + off} C${end - t.len * 0.45} ${MID + off} ${end - t.len * 0.2} ${MID + off * 0.35} ${end} ${MID}`;
            return (
              <g key={t.id}>
                <path d={d} fill="none" stroke={`url(#${uid}-halo)`} strokeWidth={w + 2.4} strokeLinecap="round" />
                <path
                  className="tl-comet-trail"
                  d={d}
                  fill="none"
                  stroke={`url(#${uid}-g${j})`}
                  strokeWidth={w}
                  strokeLinecap="round"
                  style={{ animationDuration: `${(1.5 - p * 0.8).toFixed(2)}s` }}
                />
                {(level === 'sparkle' || level === 'glow') &&
                  [0, 1, 2].map((k) => {
                    const r = rand(j * 7 + k);
                    return (
                      <circle
                        key={k}
                        className="tl-comet-spark"
                        cx={end - t.len * (0.25 + r * 0.6)}
                        cy={MID + off * (0.4 + r * 0.6) + (rand(j * 7 + k + 3) * 3 - 1.5)}
                        r={1}
                        fill={t.color}
                        style={{ animationDelay: `${(rand(j * 7 + k + 5) * 1.6).toFixed(2)}s` }}
                      />
                    );
                  })}
              </g>
            );
          })}
        </>
      )}
    </svg>
  );
}

export const comet: TimelineStyle = {
  id: 'comet',
  name: 'Comet',
  blurb: 'Contrails in your area colors, longer and livelier as the day fills in.',
  above: 0,
  below: 0,
  Component: CometView,
};
