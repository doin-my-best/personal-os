import { useEffect, useRef } from 'react';
import type { StyleProps, TimelineStyle } from '../types';
import { rgba, rgbOf, useCanvas } from './canvasKit';

/** Longest a contrail can get, in px (and never longer than the line behind the dot). */
const MAX_TAIL = 240;
/** Half the height the trails can weave through. */
const BAND = 16;
/** How far behind the dot a trail takes to ease from the dot out to its full offset and weave. */
const EASE = 44;

/** 0 to 1 with no corners at either end, so the trails leave the dot in one smooth sweep. */
const smooth = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};

/**
 * Contrails behind the dot, one per area in the mix, longer for the bigger shares. They leave the dot flat
 * and pick up a gentle weave as they stretch back, the ripples always traveling away from the dot like
 * exhaust. The more of the plan is done, the longer and livelier they get: sparks drift back along them
 * past two thirds, and the dot glows when the plan is done. Each trail sits just off the line, with a thin
 * gap in the page color around it, so none can hide in the line.
 */
function CometView({ progress, mix, room, still }: StyleProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const p = Math.min(1, Math.max(0, progress));
  const max = Math.max(24, Math.min(MAX_TAIL, room - 8));
  const trails = mix.map((m) => ({ ...m, len: Math.min(max, 18 + p * (max - 18) * (0.55 + 0.45 * m.share)) }));
  const longest = p > 0 && trails.length ? Math.max(...trails.map((t) => t.len)) : 0;
  const level = p >= 1 ? 'glow' : p >= 0.65 ? 'sparkle' : 'calm';
  const key = `${p.toFixed(3)}|${trails.map((t) => `${t.color}:${t.share.toFixed(2)}`).join(',')}|${Math.round(room)}`;

  // The line goes quiet under the comet: its color fades to the plain track across the longest trail, so a
  // trail of any color shows against it.
  useEffect(() => {
    const track = wrap.current?.closest<HTMLElement>('.day-track, .tl-tile-track');
    if (!track) return;
    if (!longest) {
      track.classList.remove('has-tail');
      return;
    }
    track.style.setProperty('--tail', `${Math.round(longest)}px`);
    track.classList.add('has-tail');
    return () => track.classList.remove('has-tail');
  }, [longest]);

  useCanvas(
    ref,
    (ctx, w, h, t) => {
      const cy = h / 2;
      const dot = w - 4;
      const bg = rgbOf('var(--bg)');
      ctx.lineCap = 'round';
      trails.forEach((tr, j) => {
        const c = rgbOf(tr.color);
        // Just off the line: the biggest share just above, then just below, then a step further out.
        const off = (j % 2 ? 1 : -1) * (Math.floor(j / 2) + 1) * 3.2;
        const amp = 1.2 + p * 3.2 * (0.6 + tr.share);
        const speed = 2 + p * 2.5;
        const width = 1.3 + tr.share * 1.3 + p * 0.5;
        const y = (d: number) => {
          const e = smooth(d / EASE);
          return cy + off * e + Math.sin(d * 0.07 - t * speed + j * 2.1) * amp * e * (0.4 + 0.6 * (d / tr.len));
        };
        // Halo first, then the trail, both in short pieces so each can fade toward the tail.
        for (const pass of [0, 1]) {
          for (let d = 0; d < tr.len; d += 2) {
            const u = d / tr.len;
            const fade = (1 - u) * (1 - u * 0.2);
            ctx.strokeStyle = pass ? rgba(c, 0.95 * fade) : rgba(bg, fade);
            ctx.lineWidth = width * (1 - u * 0.5) + (pass ? 0 : 2.4);
            ctx.beginPath();
            ctx.moveTo(dot - d, y(d));
            ctx.lineTo(dot - d - 2, y(d + 2));
            ctx.stroke();
          }
        }
        if (level !== 'calm') {
          for (let n = 0; n < 4; n++) {
            const ph = (t * (0.35 + n * 0.07) + n * 0.27 + j * 0.13) % 1;
            const d = ph * tr.len;
            const e = smooth(d / EASE);
            const sy = cy + off * e + Math.sin(d * 0.07 - t * speed + j * 2.1 + 1.3) * (amp + 2) * e;
            ctx.fillStyle = rgba(c, 0.8 * (1 - ph));
            ctx.beginPath();
            ctx.arc(dot - d, sy, 1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      });
    },
    still,
    key,
  );

  if (!longest) return <div ref={wrap} />;
  const height = BAND * 2 + 4;
  return (
    <div ref={wrap} className={`tl-comet ${level}`} style={{ width: room, height, marginTop: -height / 2 }}>
      <canvas ref={ref} />
    </div>
  );
}

export const comet: TimelineStyle = {
  id: 'comet',
  name: 'Comet',
  blurb: 'Contrails in your area colors, longer and livelier as the day fills in.',
  above: BAND - 4,
  below: BAND - 4,
  Component: CometView,
};
