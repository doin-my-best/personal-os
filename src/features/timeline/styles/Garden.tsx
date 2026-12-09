import { MID, colorSlots, rand } from '../TimelineLayer';
import type { StyleProps, TimelineStyle } from '../types';

const PLANTS = 7;
const GAP = 11;
/** How far the bed's right end sits from the dot. */
const INSET = 10;

/**
 * A small garden bed just behind the dot. As today's plan gets done it goes from bare soil to sprouts, then
 * leaves and buds, and blooms fully when the plan is done. Flowers take the area colors in proportion.
 */
function GardenView({ progress: p, mix, room }: StyleProps) {
  const W = room;
  const right = W - INSET;
  const width = (PLANTS - 1) * GAP + 12;
  const left = right - width;
  if (left < 2) return null;
  const colors = colorSlots(mix, PLANTS);
  // Plants grow in a scattered order, so the bed fills in naturally rather than left to right.
  const order = [3, 1, 5, 0, 4, 6, 2];
  return (
    <svg className="tl-garden" width={W} height={2 * MID} viewBox={`0 0 ${W} ${2 * MID}`}>
      <path d={`M${left} ${MID - 1} Q${left + width / 2} ${MID - 5} ${right} ${MID - 1}`} fill="none" stroke="var(--text-3)" strokeOpacity="0.45" strokeWidth="1" />
      {order.map((k, rank) => {
        const g = Math.max(0, Math.min(1, p * 1.35 - rank * 0.05));
        if (g <= 0) return null;
        const x = left + 6 + k * GAP;
        const base = MID - 2 - Math.sin(((x - left) / width) * Math.PI) * 3;
        const h = 3 + g * 13 + (k % 2) * 2;
        const top = base - h;
        const bloom = p >= 1 || g >= 0.98;
        const c = colors[k];
        return (
          <g key={k} className="tl-sway" style={{ ['--d' as string]: `${(rand(k) * 3).toFixed(2)}s`, transformOrigin: `${x}px ${base}px` }}>
            <path d={`M${x} ${base} L${x} ${top}`} stroke="#5B8A3C" strokeWidth="1.3" strokeLinecap="round" />
            {g > 0.3 && <path d={`M${x} ${base - h * 0.45} q-5 -1.5 -6 -5 q5 0.8 6 5`} fill="#8DBE5A" />}
            {g > 0.55 && k % 2 === 1 && <path d={`M${x} ${base - h * 0.65} q5 -1.5 6 -5 q-5 0.8 -6 5`} fill="#8DBE5A" />}
            {bloom ? (
              <g>
                {[0, 1, 2, 3, 4].map((i) => (
                  <circle key={i} cx={x + Math.cos(i * 1.257 - 1.57) * 2.6} cy={top - 2 + Math.sin(i * 1.257 - 1.57) * 2.6} r="1.8" fill={c} />
                ))}
                <circle cx={x} cy={top - 2} r="1.3" fill="#F2C14E" />
              </g>
            ) : g > 0.6 ? (
              <ellipse cx={x} cy={top - 1.4} rx="1.9" ry="2.4" fill={c} />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export const garden: TimelineStyle = {
  id: 'garden',
  name: 'Garden',
  blurb: 'A small bed behind the dot: sprouts, then buds, then full bloom.',
  above: 10,
  below: 0,
  Component: GardenView,
};
