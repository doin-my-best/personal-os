import { useRef } from 'react';
import type { StyleProps, TimelineStyle } from '../types';
import { type RGB, isDark, rgba, rgbOf, useCanvas } from './canvasKit';
import './Starlines.css';

/** How far above and below the line the stars travel. */
const BAND = 10;
/** Stars scale with the length of line behind the dot, within these limits. */
const MIN_STARS = 30;
const MAX_STARS = 60;
/** Space kept clear in front of the dot. */
const CLEAR = 7;

type Star = { x: number; y: number; z: number; color: string | null };

/**
 * Starlines: a side view of hyperspace. Small stars stream past the line behind the dot, right to left,
 * and stretch into streaks as today's plan gets done. Brighter stars take your area colors.
 */
function Starlines({ progress, mix, room, still }: StyleProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stars = useRef<Star[]>([]);
  const p = Math.min(1, Math.max(0, progress));
  const key = `${p.toFixed(3)}|${mix.map((m) => `${m.color}:${m.share.toFixed(2)}`).join(',')}|${Math.round(room)}`;

  const pick = () => {
    if (!mix.length) return null;
    let r = Math.random();
    for (const m of mix) {
      r -= m.share;
      if (r < 0) return m.color;
    }
    return mix[0].color;
  };

  useCanvas(
    ref,
    (ctx, w, h, _t, dt) => {
      const cy = h / 2;
      const end = w - CLEAR;
      if (end < 10) return;
      const spawn = (s: Star, anywhere: boolean) => {
        s.x = anywhere ? Math.random() * end : end - Math.random() * 10;
        s.y = cy + (Math.random() * 2 - 1) * (BAND - 1);
        s.z = Math.random();
        s.color = s.z > 0.55 ? pick() : null;
      };
      const count = Math.max(MIN_STARS, Math.min(MAX_STARS, Math.round(end / 9)));
      if (stars.current.length !== count) {
        stars.current = Array.from({ length: count }, () => {
          const s = { x: 0, y: 0, z: 0, color: null } as Star;
          spawn(s, true);
          return s;
        });
      }
      const dark = isDark();
      const neutral: RGB = dark ? [200, 200, 205] : rgbOf('var(--text-3)');
      const speed = 0.3 + p * 9;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, end, h);
      ctx.clip();
      ctx.lineCap = 'round';
      for (const s of stars.current) {
        s.x -= speed * (0.4 + s.z * 0.9) * dt;
        const len = 2 + p * (18 + s.z * 70);
        if (s.x + len < 0) spawn(s, false);
        const base: RGB = dark && s.z > 0.85 ? [240, 240, 235] : s.color ? rgbOf(s.color) : neutral;
        // Fade in as they leave the dot, so streaks don't pop into being.
        const fadeIn = Math.min(1, (end - s.x) / 24);
        const a = ((dark ? 0.35 : 0.28) + s.z * 0.5) * fadeIn;
        const g = ctx.createLinearGradient(s.x, 0, s.x + len, 0);
        g.addColorStop(0, rgba(base, a));
        g.addColorStop(1, rgba(base, 0));
        ctx.strokeStyle = g;
        ctx.lineWidth = 0.6 + s.z * 1.1;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + len, s.y);
        ctx.stroke();
      }
      ctx.restore();
    },
    still,
    key,
  );

  if (p <= 0 || room < 24) return null;
  const height = BAND * 2 + 4;
  return (
    <div className="tl-stars" style={{ width: room, height, marginTop: -height / 2 }} aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}

export const starlines: TimelineStyle = {
  id: 'starlines',
  name: 'Starlines',
  blurb: 'Stars stream past and stretch into streaks the more you get done.',
  above: BAND,
  below: BAND,
  Component: Starlines,
};
