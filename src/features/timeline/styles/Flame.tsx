import { useRef } from 'react';
import type { StyleProps, TimelineStyle } from '../types';
import { type RGB, isDark, rgba, rgbOf, useCanvas } from './canvasKit';
import './Flame.css';

const ABOVE = 18;
const BELOW = 9;
/** The flame's rounded head wraps just past the dot, behind it. */
const AHEAD = 12;

const CREAM: RGB = [255, 244, 214];

/**
 * Flame: a flat, translucent flame trails back from the dot, built from your top area colors out to a
 * pale core. It grows longer and taller as today's plan gets done, and its tongues flicker. The dot itself
 * stays the theme color; the flame only sits behind it.
 */
function Flame({ progress, mix, room, still }: StyleProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const p = Math.min(1, Math.max(0, progress));
  const len = Math.max(18, Math.min(20 + p * 70, room - 10));
  const outer = mix[0]?.color ?? 'var(--accent-text)';
  const middle = mix[1]?.color ?? outer;
  const key = `${p.toFixed(3)}|${outer}|${middle}|${Math.round(len)}`;

  useCanvas(
    ref,
    (ctx, w, h, t) => {
      const nowX = w - AHEAD;
      const cy = h / 2;
      const layers: { c: RGB; a: number }[] = [
        { c: rgbOf(outer), a: 0.34 },
        { c: rgbOf(middle), a: 0.36 },
        { c: CREAM, a: isDark() ? 0.45 : 0.6 },
      ];
      const R = 3.5 + p * 4.5;
      const dark = isDark();
      if (dark) ctx.globalCompositeOperation = 'lighter';
      // Each tongue: [share of the full length, angle back from straight ahead (deg), base offset behind the dot].
      const tongues: [number, number, number][] = [
        [1, 174, 0.2],
        [0.78, 168, 0.5],
        [0.6, 160, 0.8],
        [0.44, 151, 1.05],
        [0.3, 141, 1.2],
      ];
      layers.forEach(({ c, a }, layer) => {
        const k = layer === 0 ? 1 : layer === 1 ? 0.74 : 0.48;
        const r = R * (layer === 2 ? 0.62 : layer === 1 ? 0.82 : 1);
        ctx.fillStyle = rgba(c, a);
        // The body: a rounded glow around the dot, stretched a little backward.
        ctx.beginPath();
        ctx.ellipse(nowX - r * 0.35, cy, r * 1.35, r, 0, 0, Math.PI * 2);
        ctx.fill();
        tongues.forEach(([share, deg, back], i) => {
          if (layer === 2 && i > 2) return;
          const flicker = 1 + 0.09 * Math.sin(t * 7.3 + i * 1.9 + layer) + 0.05 * Math.sin(t * 12.1 + i);
          const L = len * k * share * flicker;
          const th = (deg * Math.PI) / 180;
          const bx = nowX - r * back;
          const by = cy - r * 0.15;
          const tipX = bx + Math.cos(th) * L;
          const tipY = by - Math.sin(th) * L * 0.75 + Math.sin(t * 5 + i * 1.3) * (1 + p * 1.5);
          const w = r * (0.95 - i * 0.08);
          // A teardrop: round at the base, pointed at the tip, with an S-shaped sway along its length.
          const sway = Math.sin(t * 6.2 + i * 2.3 + layer) * w * 0.6;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.bezierCurveTo(bx + (tipX - bx) * 0.55, tipY - w * 0.2 + sway, bx + (tipX - bx) * 0.2, by - w * 1.05, bx, by - w);
          ctx.arc(bx, by, w, -Math.PI / 2, Math.PI / 2, false);
          ctx.bezierCurveTo(bx + (tipX - bx) * 0.25, by + w * 0.9, bx + (tipX - bx) * 0.6, tipY + w * 0.5 + sway * 0.6, tipX, tipY);
          ctx.closePath();
          ctx.fill();
        });
        // Embers breaking off the top and drifting back.
        if (layer < 2) {
          for (let j = 0; j < 3; j++) {
            const ph = (t * (0.5 + j * 0.13) + j * 0.37 + layer * 0.2) % 1;
            const fx = nowX - len * k * (0.2 + ph * 0.55);
            const fy = cy - R * (1.2 + ph * 1.1) - ph * 4;
            const fr = R * 0.28 * (1 - ph);
            if (fr < 0.4 || fy < 1) continue;
            ctx.globalAlpha = 1 - ph * 0.7;
            ctx.beginPath();
            ctx.ellipse(fx, fy, fr * 1.4, fr, -0.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
      });
      ctx.globalCompositeOperation = 'source-over';
    },
    still,
    key,
  );

  if (p <= 0 || room < 28) return null;
  const width = len + AHEAD + 4;
  const height = ABOVE * 2;
  return (
    <div
      className="tl-flame"
      style={{ right: -AHEAD, width, height, marginTop: -height / 2 }}
      aria-hidden="true"
    >
      <canvas ref={ref} />
    </div>
  );
}

export const flame: TimelineStyle = {
  id: 'flame',
  name: 'Flame',
  blurb: 'A soft flame in your colors trails the dot, bigger as you go.',
  above: ABOVE,
  below: BELOW,
  Component: Flame,
};
