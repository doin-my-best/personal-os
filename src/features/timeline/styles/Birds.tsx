import type { StyleProps, TimelineStyle } from '../types';
import { seeded, spread } from './canvasKit';
import './Birds.css';

const ABOVE = 14;
/** Most birds on the wire at once, and the room each one needs. */
const MAX = 12;
const GAP = 17;
/** Clear space between the nearest bird and the dot. */
const FIRST = 16;

/** One little bird perched on the line, facing right (flip with scale(-1, 1)). */
function Bird({ x, y, color, face, delay, flap, still }: { x: number; y: number; color: string; face: 1 | -1; delay: number; flap: boolean; still: boolean }) {
  return (
    <g className={still ? '' : 'tl-bird-hop'} style={{ ['--d' as string]: `${delay.toFixed(2)}s` }}>
      <g transform={`translate(${x.toFixed(1)} ${y}) scale(${face} 1)`}>
        <path d="M-5 -4 L-9 -2 L-5 -2.5 Z" fill={color} />
        <path d="M-6 -3.6 Q-5 -8.6 1 -8.2 Q5.6 -8 5.4 -4 Q5.2 -0.8 0 -0.8 L-4 -0.8 Q-6.6 -1.2 -6 -3.6 Z" fill={color} />
        <circle cx="3.4" cy="-8.4" r="2.7" fill={color} />
        <circle cx="4.2" cy="-8.9" r="0.65" fill="#fff" />
        <path d="M5.9 -8.6 L8.2 -8 L5.9 -7.4 Z" fill="#EF9F27" />
        {flap ? (
          <path className={still ? '' : 'tl-bird-wing'} d="M-2.6 -5.4 Q0.4 -11 3 -5.8 Z" fill={color} opacity="0.85" />
        ) : (
          <path d="M-3.6 -4.8 Q-0.4 -6.6 2.4 -4.4 Q-0.6 -3 -3.6 -4.8 Z" fill="#000" opacity="0.14" />
        )}
        <line x1="-1" y1="-0.8" x2="-1" y2="0" className="tl-bird-leg" />
        <line x1="1.4" y1="-0.8" x2="1.4" y2="0" className="tl-bird-leg" />
      </g>
    </g>
  );
}

/**
 * Birds on a wire: little birds land on the line behind the dot as today's plan gets done. A full day is
 * a full wire. Colors follow the area mix, interleaved, and placement is stable from render to render.
 */
function Birds({ progress, mix, room, still }: StyleProps) {
  if (progress <= 0) return null;
  const fit = Math.max(0, Math.floor((room - FIRST - 6) / GAP) + 1);
  const n = Math.min(fit, Math.max(1, Math.round(Math.min(1, progress) * MAX)));
  if (n <= 0) return null;
  const colors = mix.length ? spread(mix, n) : Array.from({ length: n }, () => 'var(--accent-text)');
  const width = FIRST + (n - 1) * GAP + 14;
  const height = ABOVE * 2;
  const cy = ABOVE;
  const full = progress >= 1;

  return (
    <div className={`tl-birds${still ? ' still' : ''}`} style={{ width, height, marginTop: -height / 2 }} aria-hidden="true">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {colors.map((c, i) => {
          const x = width - FIRST - i * GAP - seeded(i) * 4;
          return (
            <Bird
              key={i}
              x={x}
              y={cy}
              color={c}
              face={seeded(i + 9) > 0.45 ? 1 : -1}
              delay={seeded(i + 3) * 6}
              flap={full && i === 0}
              still={still}
            />
          );
        })}
      </svg>
    </div>
  );
}

export const birds: TimelineStyle = {
  id: 'birds',
  name: 'Birds on a wire',
  blurb: 'Little birds land on the line. A full day is a full wire.',
  above: ABOVE,
  below: 0,
  Component: Birds,
};
