import { useRef } from 'react';
import type { StyleProps, TimelineStyle } from '../types';
import { rgba, rgbOf, spread, useCanvas } from './canvasKit';
import { trailLength } from './trailKit';
import './trails.css';

const BAND = 12;

/**
 * Kite tail: a thin tail trails back from the dot and waves, with a little bow every couple of links in your
 * area colors. The more of today's plan is done, the longer the tail.
 */
function KiteTail({ progress, mix, room, still }: StyleProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const p = Math.min(1, Math.max(0, progress));
  const key = `${p.toFixed(3)}|${mix.map((m) => `${m.color}:${m.share.toFixed(2)}`).join(',')}|${Math.round(room)}`;

  useCanvas(
    ref,
    (ctx, w, h, t) => {
      const cy = h / 2;
      const dot = w - 4;
      const len = Math.min(trailLength(p, room), dot - 2);
      const n = Math.max(2, Math.round(len / 9));
      const bows = spread(mix.length ? mix : [{ color: 'var(--accent-text)', share: 1 }], Math.ceil(n / 2));
      const line = rgbOf('var(--text-3)');
      const pts: [number, number][] = [];
      ctx.strokeStyle = rgba(line, 0.6);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const x = dot - 3 - u * len;
        // Still at the dot, waving more toward the end of the tail.
        const y = cy + Math.sin(t * 4 - u * 7) * u * 7;
        pts.push([x, y]);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
      for (let i = 2, b = 0; i <= n; i += 2, b++) {
        const [bx, by] = pts[i];
        const c = rgbOf(bows[b % bows.length]);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(Math.sin(t * 9 + i) * 0.25);
        ctx.fillStyle = rgba(c, 1 - (i / n) * 0.5);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-2.8, -2.4);
        ctx.lineTo(-2.8, 2.4);
        ctx.closePath();
        ctx.moveTo(0, 0);
        ctx.lineTo(2.8, -2.4);
        ctx.lineTo(2.8, 2.4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    },
    still,
    key,
  );

  if (p <= 0 || room < 24) return null;
  const height = BAND * 2 + 4;
  return (
    <div className="tl-trail" style={{ width: room, height, marginTop: -height / 2 }} aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}

export const kite: TimelineStyle = {
  id: 'kite',
  name: 'Kite tail',
  blurb: 'A waving tail with bows in your colors, longer as you go.',
  above: BAND - 2,
  below: BAND - 2,
  Component: KiteTail,
};
