import { useEffect, useRef } from 'react';
import type { PlayProps } from './Breather';
import { haptic, reducedMotion } from './lib';

const TINES = 5;
const GAP = 7; // px between rake tines

/** A small zen garden: drag to rake grooves into the sand, then smooth it and start again. */
export function Sand(_: PlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<{ smooth: () => void; rake: (x: number, y: number, first: boolean) => void } | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const dark = document.documentElement.dataset.theme === 'dark';
    const sand = dark ? [92, 82, 70] : [233, 223, 204];
    let w = 0;
    let h = 0;
    let dpr = 1;
    let base: HTMLCanvasElement | null = null; // smooth sand, grain and stones
    let marks: HTMLCanvasElement | null = null; // the rake lines
    let sweep = 0;
    let raf = 0;

    const rgb = (k: number, a = 1) => `rgba(${sand.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))).join(',')},${a})`;

    function paintBase() {
      base = document.createElement('canvas');
      base.width = c.width;
      base.height = c.height;
      const b = base.getContext('2d')!;
      b.scale(dpr, dpr);
      b.fillStyle = rgb(1);
      b.fillRect(0, 0, w, h);
      // Fine grain.
      for (let i = 0; i < (w * h) / 9; i++) {
        b.fillStyle = Math.random() < 0.5 ? rgb(0.9, 0.35) : rgb(1.06, 0.45);
        b.fillRect(Math.random() * w, Math.random() * h, 1, 1);
      }
      // Two smooth stones, with a ring raked around each.
      for (const [sx, sy, sr] of [
        [w * 0.72, h * 0.3, Math.min(w, h) * 0.07],
        [w * 0.28, h * 0.72, Math.min(w, h) * 0.05],
      ]) {
        for (let k = 1; k <= 3; k++) {
          b.beginPath();
          b.arc(sx, sy, sr + k * GAP + 2, 0, Math.PI * 2);
          b.strokeStyle = rgb(0.86, 0.6);
          b.lineWidth = 1.6;
          b.stroke();
          b.beginPath();
          b.arc(sx, sy + 1, sr + k * GAP + 2, 0, Math.PI * 2);
          b.strokeStyle = rgb(1.08, 0.7);
          b.lineWidth = 1;
          b.stroke();
        }
        const grad = b.createRadialGradient(sx - sr * 0.35, sy - sr * 0.4, sr * 0.1, sx, sy, sr);
        grad.addColorStop(0, dark ? '#8a8780' : '#a9a69e');
        grad.addColorStop(1, dark ? '#3d3b37' : '#6e6b64');
        b.beginPath();
        b.ellipse(sx, sy, sr, sr * 0.82, 0, 0, Math.PI * 2);
        b.fillStyle = grad;
        b.fill();
      }
    }

    function freshMarks() {
      marks = document.createElement('canvas');
      marks.width = c.width;
      marks.height = c.height;
      marks.getContext('2d')!.scale(dpr, dpr);
    }

    function draw() {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      if (base) g.drawImage(base, 0, 0);
      if (marks) {
        if (sweep > 0) {
          // Smoothing: the rake lines vanish behind a soft sweep from left to right.
          const x = sweep * c.width;
          g.drawImage(marks, x, 0, c.width - x, c.height, x, 0, c.width - x, c.height);
        } else g.drawImage(marks, 0, 0);
      }
    }

    const size = () => {
      const r = c.getBoundingClientRect();
      dpr = Math.min(3, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      paintBase();
      freshMarks();
      draw();
    };

    api.current = {
      rake(x, y, first) {
        const m = marks?.getContext('2d');
        const prev = last.current;
        last.current = { x, y };
        if (!m || first || !prev) return;
        const dx = x - prev.x;
        const dy = y - prev.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.5) return;
        const nx = -dy / len;
        const ny = dx / len;
        m.lineCap = 'round';
        for (let t = 0; t < TINES; t++) {
          const o = (t - (TINES - 1) / 2) * GAP;
          // Each groove: a shadowed trough with a bright ridge just beside it.
          m.beginPath();
          m.moveTo(prev.x + nx * o, prev.y + ny * o);
          m.lineTo(x + nx * o, y + ny * o);
          m.strokeStyle = rgb(0.8, 0.55);
          m.lineWidth = 2.4;
          m.stroke();
          m.beginPath();
          m.moveTo(prev.x + nx * (o + 1.6), prev.y + ny * (o + 1.6));
          m.lineTo(x + nx * (o + 1.6), y + ny * (o + 1.6));
          m.strokeStyle = rgb(1.1, 0.75);
          m.lineWidth = 1.1;
          m.stroke();
        }
        draw();
      },
      smooth() {
        if (reducedMotion()) {
          freshMarks();
          draw();
          return;
        }
        const start = performance.now();
        const step = (now: number) => {
          sweep = Math.min(1, (now - start) / 700);
          draw();
          if (sweep < 1) raf = requestAnimationFrame(step);
          else {
            sweep = 0;
            freshMarks();
            draw();
          }
        };
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(step);
      },
    };

    const ro = new ResizeObserver(size);
    ro.observe(c);
    size();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  return (
    <div className="sand-wrap">
      <canvas
        ref={canvas}
        className="sand play-surface"
        aria-label="A small zen garden. Drag to rake the sand."
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          const [x, y] = at(e);
          api.current?.rake(x, y, true);
          haptic(4);
        }}
        onPointerMove={(e) => {
          if (!e.buttons) return;
          const [x, y] = at(e);
          api.current?.rake(x, y, false);
        }}
        onPointerUp={() => (last.current = null)}
        onPointerCancel={() => (last.current = null)}
      />
      <div className="play-foot">
        <span className="play-count">Drag to rake.</span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            api.current?.smooth();
            haptic(8);
          }}
        >
          Smooth it
        </button>
      </div>
    </div>
  );
}
