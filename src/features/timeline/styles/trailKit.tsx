import { useRef } from 'react';
import type { AreaShare, StyleProps, TimelineStyle } from '../types';
import { type RGB, rgbOf, useCanvas } from './canvasKit';
import './trails.css';

/* A small particle engine for the trail styles (Confetti, Leaves, Stardust): things leave the dot and drift
   back along the line on a gentle breeze, more of them and farther the more of today's plan is done. */

export type Part = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  age: number;
  life: number;
  c: RGB;
  ph: number;
  s: number;
};

export type TrailSpec = {
  id: string;
  name: string;
  blurb: string;
  /** Pieces per second at full progress, before the progress curve. */
  rate: number;
  /** Half the height the pieces can wander through. */
  band: number;
  /** Tweak a freshly made piece (speed, size, life). */
  tune?: (q: Part) => void;
  /** Draw one piece at its place, with its fade already worked out. */
  draw: (ctx: CanvasRenderingContext2D, q: Part, a: number) => void;
};

/** A color from today's mix, weighted by share. */
function picker(mix: AreaShare[]) {
  const list = mix.length ? mix : [{ id: 'none', color: 'var(--accent-text)', share: 1 }];
  const total = list.reduce((s, m) => s + m.share, 0) || 1;
  return () => {
    let u = Math.random() * total;
    for (const m of list) {
      u -= m.share;
      if (u <= 0) return rgbOf(m.color);
    }
    return rgbOf(list[list.length - 1].color);
  };
}

/** How far back the trail reaches, from a short tuft to most of the line. */
export const trailLength = (p: number, room: number) => 30 + p * Math.min(Math.max(0, room - 20), 220);

export function makeTrail(spec: TrailSpec): TimelineStyle {
  function Trail({ progress, mix, room, still }: StyleProps) {
    const ref = useRef<HTMLCanvasElement>(null);
    const parts = useRef<Part[]>([]);
    const acc = useRef(0);
    const warm = useRef(-1);
    const p = Math.min(1, Math.max(0, progress));
    const pick = picker(mix);
    const key = `${p.toFixed(3)}|${mix.map((m) => `${m.color}:${m.share.toFixed(2)}`).join(',')}|${Math.round(room)}`;

    const spawn = (dot: number, cy: number): Part => {
      const sp = (16 + 22 * p) * 1.25;
      const q: Part = {
        x: dot - 4,
        y: cy + (Math.random() - 0.5) * 6,
        vx: -(sp + Math.random() * sp * 0.5),
        vy: (Math.random() - 0.5) * 3,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 4,
        age: 0,
        life: 0,
        c: pick(),
        ph: Math.random() * 6.28,
        s: 1,
      };
      q.life = (trailLength(p, room) / -q.vx) * (0.8 + Math.random() * 0.35);
      spec.tune?.(q);
      return q;
    };

    const advance = (sec: number, dot: number, cy: number) => {
      if (p > 0) {
        acc.current += sec * spec.rate * (0.3 + p * 1.1);
        while (acc.current >= 1) {
          acc.current -= 1;
          parts.current.push(spawn(dot, cy));
        }
      }
      parts.current = parts.current.filter((q) => (q.age += sec) < q.life);
      for (const q of parts.current) {
        q.x += q.vx * sec;
        q.y += q.vy * sec;
        q.rot += q.vr * sec;
      }
    };

    useCanvas(
      ref,
      (ctx, w, h, t, dt) => {
        const dot = w - 4;
        const cy = h / 2;
        // Start full rather than empty: on first paint, and whenever progress jumps, run the breeze ahead.
        if (warm.current < 0 || Math.abs(warm.current - p) > 0.15) {
          warm.current = p;
          parts.current = [];
          acc.current = 0;
          for (let i = 0; i < 150; i++) advance(1 / 30, dot, cy);
        }
        advance(Math.min(0.05, dt / 60), dot, cy);
        for (const q of parts.current) {
          const a = Math.min(1, q.age * 8) * (1 - q.age / q.life);
          ctx.save();
          // The breeze: a gentle rise and fall as each piece drifts back.
          ctx.translate(q.x, q.y + Math.sin(q.age * 3.2 + q.ph) * 3);
          spec.draw(ctx, q, a);
          ctx.restore();
        }
        void t;
      },
      still,
      key,
    );

    if (p <= 0 || room < 24) return null;
    const height = spec.band * 2 + 4;
    return (
      <div className="tl-trail" style={{ width: room, height, marginTop: -height / 2 }} aria-hidden="true">
        <canvas ref={ref} />
      </div>
    );
  }

  return { id: spec.id, name: spec.name, blurb: spec.blurb, above: spec.band - 4, below: spec.band - 4, Component: Trail };
}

/** Lighter or darker version of a color: k > 0 toward white, k < 0 toward black. */
export const shade = (c: RGB, k: number): RGB =>
  (k >= 0 ? c.map((v) => Math.round(v + (255 - v) * k)) : c.map((v) => Math.round(v * (1 + k)))) as RGB;
