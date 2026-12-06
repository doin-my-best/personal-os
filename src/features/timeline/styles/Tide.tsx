import { useId } from 'react';
import { MID } from '../TimelineLayer';
import type { StyleProps, TimelineStyle } from '../types';

/** The deepest the tide gets under the line, in px. */
const DEPTH = 12;

/**
 * A soft, translucent tide under the line behind the dot, in the area colors, rising as the plan gets done
 * and drifting slowly.
 */
function TideView({ progress: p, mix, room }: StyleProps) {
  const uid = useId().replace(/:/g, '');
  const W = room;
  if (p <= 0 || !mix.length || W < 12) return null;
  const level = 2 + p * (DEPTH - 2);
  const bottom = MID + DEPTH + 2;
  // One wave shape, a little wider than the line so it can drift without showing an edge.
  const wave = (top: number) => {
    let d = `M-24 ${bottom} L-24 ${top}`;
    for (let x = -24; x <= W + 24; x += 12) d += ` q3 -2.4 6 0 t6 0`;
    return `${d} L${W + 24} ${bottom} Z`;
  };
  return (
    <svg className="tl-tide" width={W} height={2 * MID} viewBox={`0 0 ${W} ${2 * MID}`}>
      <defs>
        <clipPath id={`${uid}-c`}>
          <rect x="2" y={MID + 1} width={W - 6} height={DEPTH + 2} rx="2" />
        </clipPath>
        {/* Soft at both ends and toward the bottom, so the tide never reads as a hard-edged bar. */}
        <linearGradient id={`${uid}-fade`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.3" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.93" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-deep`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.25" />
        </linearGradient>
        <mask id={`${uid}-m`}>
          <rect x="0" y="0" width={W} height={2 * MID} fill={`url(#${uid}-fade)`} />
        </mask>
        <mask id={`${uid}-d`}>
          <rect x="0" y={MID} width={W} height={DEPTH + 3} fill={`url(#${uid}-deep)`} />
        </mask>
      </defs>
      <g mask={`url(#${uid}-m)`}>
        <g clipPath={`url(#${uid}-c)`} mask={`url(#${uid}-d)`}>
        {mix.map((m, i) => (
          <g key={m.id} className="tl-drift" style={{ animationDuration: `${(4 + i * 1.3).toFixed(1)}s`, animationDirection: i % 2 ? 'reverse' : 'normal' }}>
            <path d={wave(MID + 1 + DEPTH - level + i * 1.6)} fill={m.color} opacity={0.16 + m.share * 0.26} />
          </g>
        ))}
        </g>
      </g>
    </svg>
  );
}

export const tide: TimelineStyle = {
  id: 'tide',
  name: 'Tide',
  blurb: 'A soft tide rises under the line in your area colors.',
  above: 0,
  below: 12,
  Component: TideView,
};
