import { MID, colorSlots } from '../TimelineLayer';
import type { StyleProps, TimelineStyle } from '../types';

const MAX = 10;
const STEP = 15;

/**
 * A string of pennants hanging under the line behind the dot, filling in as the plan gets done, in the area
 * colors. When the plan is done, a small flag goes up at the dot.
 */
function BuntingView({ progress: p, mix, room }: StyleProps) {
  const W = room;
  const fit = Math.max(0, Math.floor((W - 14) / STEP));
  const n = Math.min(fit, Math.round(p * MAX));
  const colors = colorSlots(mix, n);
  const x1 = W - 7;
  const x0 = x1 - n * STEP - 2;
  const sag = 5;
  const y = (x: number) => MID + 1 + Math.sin(((x - x0) / (x1 - x0)) * Math.PI) * sag;
  return (
    <svg className="tl-bunting" width={W} height={2 * MID} viewBox={`0 0 ${W} ${2 * MID}`}>
      {n > 0 && (
        <>
          <path d={`M${x0} ${MID + 1} Q${(x0 + x1) / 2} ${MID + 1 + sag * 2} ${x1} ${MID + 1}`} fill="none" stroke="var(--text-3)" strokeOpacity="0.55" strokeWidth="0.8" />
          {colors.map((c, k) => {
            const x = x0 + STEP / 2 + 2 + k * STEP;
            const yy = y(x);
            return (
              <path
                key={k}
                className="tl-sway"
                style={{ ['--d' as string]: `${(k * 0.21).toFixed(2)}s`, transformOrigin: `${x}px ${yy}px` }}
                d={`M${x - 5} ${yy} L${x + 5} ${yy} L${x} ${yy + 10} Z`}
                fill={c}
              />
            );
          })}
        </>
      )}
      {p >= 1 && (
        <g className="tl-pop" style={{ transformOrigin: `${W}px ${MID}px` }}>
          <line x1={W} y1={MID - 4} x2={W} y2={MID - 16} stroke="var(--text-3)" strokeWidth="1" />
          <path d={`M${W} ${MID - 16} l9 3 l-9 3 z`} fill={colors[0] ?? 'var(--accent-text)'} />
        </g>
      )}
    </svg>
  );
}

export const bunting: TimelineStyle = {
  id: 'bunting',
  name: 'Bunting',
  blurb: 'Pennants fill a string under the line, and a flag goes up when you’re done.',
  above: 4,
  below: 14,
  Component: BuntingView,
};
