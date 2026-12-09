import { MID, colorSlots, rand } from '../TimelineLayer';
import type { StyleProps, TimelineStyle } from '../types';

const MAX = 8;

/**
 * Soft glowing fireflies drifting around the now-dot in the area colors. More of them, and brighter, as the
 * plan gets done; when it's all done they settle into a calm ring.
 */
function FirefliesView({ progress: p, mix, room }: StyleProps) {
  const W = room;
  const n = p > 0 ? Math.max(1, Math.round(p * MAX)) : 0;
  if (!n) return null;
  const full = p >= 1;
  const colors = colorSlots(mix, n);
  const cx = W;
  return (
    <svg className={`tl-fireflies${full ? ' full' : ''}`} width={W} height={2 * MID} viewBox={`0 0 ${W} ${2 * MID}`}>
      <g className="tl-orbit" style={{ transformOrigin: `${cx}px ${MID}px` }}>
        {colors.map((c, k) => {
          const a = full ? (k / MAX) * Math.PI * 2 : k * 2.39 + rand(k) * 0.6;
          const r = full ? 13 : 9 + rand(k + 11) * 8;
          const x = cx + Math.cos(a) * r;
          const y = MID + Math.sin(a) * r * (full ? 0.9 : 0.62);
          const core = 1.3 + p * 0.8;
          return (
            <g key={k} className="tl-twinkle" style={{ ['--d' as string]: `${(rand(k + 5) * 2.4).toFixed(2)}s` }}>
              <circle cx={x} cy={y} r={core * 2.8} fill={c} opacity={0.1 + p * 0.08} />
              <circle cx={x} cy={y} r={core} fill={c} />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export const fireflies: TimelineStyle = {
  id: 'fireflies',
  name: 'Fireflies',
  blurb: 'Glowing fireflies gather around the dot, settling into a ring when you’re done.',
  above: 6,
  below: 6,
  Component: FirefliesView,
};
