import { useRef } from 'react';
import type { StyleProps, TimelineStyle } from '../types';
import { rgba, rgbOf, useCanvas } from './canvasKit';
import './Plasma.css';

const BAND = 12;
/** Space kept clear in front of the dot. */
const CLEAR = 7;
/** An unhurried drift: 0.4 of the first version's pace. */
const PACE = 0.4;

/**
 * Plasma: soft ribbons of light, one per area, twist around the line behind the dot. They grow livelier
 * (wider swings, faster drift) as today's plan gets done.
 */
function Plasma({ progress, mix, room, still }: StyleProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const p = Math.min(1, Math.max(0, progress));
  const ribbons = (mix.length ? mix : [{ id: 'none', color: 'var(--accent-text)', share: 1 }]).slice(0, 4);
  const key = `${p.toFixed(3)}|${ribbons.map((r) => `${r.color}:${r.share.toFixed(2)}`).join(',')}|${Math.round(room)}`;

  useCanvas(
    ref,
    (ctx, w, h, t) => {
      const cy = h / 2;
      const end = w - CLEAR;
      if (end < 10) return;
      ctx.lineCap = 'round';
      ribbons.forEach((r, i) => {
        const c = rgbOf(r.color);
        const amp = Math.min(BAND - 2, 2 + p * 8 * (0.5 + r.share));
        const speed = (1.5 + p * 3) * PACE;
        ctx.strokeStyle = rgba(c, 0.3 + p * 0.4);
        ctx.lineWidth = 1.2 + r.share * 2.2;
        ctx.beginPath();
        for (let x = 0; x <= end; x += 2) {
          const u = x / end;
          // Swell through the middle of the line and settle back onto it near the dot.
          const env = (Math.sin(Math.PI * u) * 0.6 + 0.4 * u) * Math.min(1, (end - x) / 18);
          const y = cy + Math.sin(x * 0.05 + t * speed + i * 2.1) * amp * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      });
    },
    still,
    key,
  );

  if (p <= 0 || room < 24) return null;
  const height = BAND * 2 + 4;
  return (
    <div className="tl-plasma" style={{ width: room, height, marginTop: -height / 2 }} aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}

export const plasma: TimelineStyle = {
  id: 'plasma',
  name: 'Plasma',
  blurb: 'Soft ribbons of your colors twist around the line, livelier as you go.',
  above: BAND,
  below: BAND,
  Component: Plasma,
};
