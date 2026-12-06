import type { StyleProps, TimelineStyle } from '../types';
import './PaperPlane.css';

/** Room above the line the plane can climb into. */
const ABOVE = 26;
/** How far the plane's nose may reach past the dot. */
const AHEAD = 12;

/**
 * Paper plane: the dot stays put while a little plane rides above it at the end of a dashed trail. The
 * trail rises along a curve, and the further today's plan gets, the longer and steeper the climb, so the
 * plane noses up more and more.
 */
function PaperPlane({ progress, mix, room, still }: StyleProps) {
  if (progress <= 0 || room < 30) return null;
  const p = Math.min(1, progress);
  const len = Math.max(24, Math.min(50 + p * 150, room - 6));
  const h = 9 + p * 13;
  const w = len + AHEAD;
  const height = ABOVE * 2;
  const cy = ABOVE;
  const dotX = len;
  const y = (x: number) => cy - h * (x / len) ** 2;

  // The trail stops just short of the plane's tail.
  const end = dotX - 8;
  let d = `M0 ${cy}`;
  for (let x = 4; x <= end; x += 4) d += ` L${x.toFixed(1)} ${y(x).toFixed(2)}`;
  d += ` L${end.toFixed(1)} ${y(end).toFixed(2)}`;

  const slope = (2 * h) / len;
  const angle = (-Math.atan(slope) * 180) / Math.PI;
  const py = y(dotX);
  const color = mix[0]?.color ?? 'var(--accent-text)';

  return (
    <div
      className={`tl-plane${still ? ' still' : ''}`}
      style={{ right: -AHEAD, width: w, height, marginTop: -height / 2 }}
      aria-hidden="true"
    >
      <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`}>
        <path className="tl-plane-trail" d={d} />
        <line className="tl-plane-tether" x1={dotX} y1={py + 5} x2={dotX} y2={cy - 7} />
        <g className="tl-plane-bob">
          <g transform={`translate(${dotX + 2} ${py.toFixed(2)}) rotate(${angle.toFixed(1)})`}>
            <path d="M-9 4 L9 0 L-9 -4 L-5 0 Z" fill={color} />
            <path d="M-5 0 L9 0 L-6 3 Z" fill="#000" opacity="0.18" />
          </g>
        </g>
      </svg>
    </div>
  );
}

export const paperPlane: TimelineStyle = {
  id: 'plane',
  name: 'Paper plane',
  blurb: 'A little plane climbs higher as your day comes together.',
  above: ABOVE,
  below: 0,
  Component: PaperPlane,
};
