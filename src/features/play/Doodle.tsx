import { useEffect, useRef, useState } from 'react';
import type { PlayProps } from './Breather';
import { haptic, reducedMotion } from './lib';

type Stroke = { color: string; pts: [number, number][]; ended: number | null };

/** How long fading ink takes to disappear after you lift your finger. */
const FADE = 6000;
const INKS = ['var(--accent)', '#3e5fcb', '#d9822b', '#7a4fb5', '#c2417a'];

/** A quiet drawing pad. With fading ink on, every line slowly disappears, so there's nothing to keep. */
export function Doodle(_: PlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const [ink, setInk] = useState(0);
  const [fading, setFading] = useState(true);
  const fadingRef = useRef(fading);
  fadingRef.current = fading;
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    let w = 0;
    let h = 0;
    let raf = 0;
    let running = false;
    const resolved = new Map<string, string>();
    const color = (v: string) => {
      if (!v.startsWith('var(')) return v;
      if (!resolved.has(v)) resolved.set(v, getComputedStyle(c).getPropertyValue(v.slice(4, -1)).trim() || '#1f6f68');
      return resolved.get(v)!;
    };

    function draw(now: number) {
      g.clearRect(0, 0, w, h);
      if (fadingRef.current) strokes.current = strokes.current.filter((s) => s.ended === null || now - s.ended < FADE);
      for (const s of strokes.current) {
        const a = fadingRef.current && s.ended !== null ? Math.max(0, 1 - (now - s.ended) / FADE) : 1;
        if (a <= 0 || s.pts.length < 1) continue;
        g.globalAlpha = a;
        g.strokeStyle = color(s.color);
        g.fillStyle = color(s.color);
        g.lineWidth = 5;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        if (s.pts.length === 1) {
          g.beginPath();
          g.arc(s.pts[0][0], s.pts[0][1], 2.5, 0, Math.PI * 2);
          g.fill();
          continue;
        }
        // Smooth the line through the midpoints of the captured points.
        g.beginPath();
        g.moveTo(s.pts[0][0], s.pts[0][1]);
        for (let i = 1; i < s.pts.length - 1; i++) {
          const [x, y] = s.pts[i];
          const [nx, ny] = s.pts[i + 1];
          g.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
        }
        const [lx, ly] = s.pts[s.pts.length - 1];
        g.lineTo(lx, ly);
        g.stroke();
      }
      g.globalAlpha = 1;
    }

    const loop = (now: number) => {
      draw(now);
      const moving = fadingRef.current && strokes.current.some((s) => s.ended !== null);
      if ((moving || strokes.current.some((s) => s.ended === null)) && !document.hidden) raf = requestAnimationFrame(loop);
      else running = false;
    };
    kick.current = () => {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(loop);
    };

    const size = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    };
    const ro = new ResizeObserver(size);
    ro.observe(c);
    size();
    const vis = () => !document.hidden && kick.current();
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  // Turning fading back on starts the clock on lines already drawn.
  useEffect(() => {
    const now = performance.now();
    if (fading) for (const s of strokes.current) if (s.ended !== null) s.ended = now;
    kick.current();
  }, [fading]);

  const at = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const end = () => {
    const s = strokes.current[strokes.current.length - 1];
    if (s && s.ended === null) s.ended = performance.now();
    kick.current();
  };

  return (
    <div className="doodle-wrap">
      <canvas
        ref={canvas}
        className="doodle play-surface"
        aria-label="A drawing pad. Draw with your finger."
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          strokes.current.push({ color: INKS[ink], pts: [at(e)], ended: null });
          if (strokes.current.length > 200) strokes.current.shift();
          kick.current();
        }}
        onPointerMove={(e) => {
          if (!e.buttons) return;
          const s = strokes.current[strokes.current.length - 1];
          if (!s || s.ended !== null) return;
          const p = at(e);
          const [lx, ly] = s.pts[s.pts.length - 1];
          if (Math.hypot(p[0] - lx, p[1] - ly) > 1.5) s.pts.push(p);
        }}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <div className="doodle-tools">
        <div className="doodle-inks" role="radiogroup" aria-label="Ink color">
          {INKS.map((c, i) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={ink === i}
              aria-label={`Ink ${i + 1}`}
              className={`doodle-ink${ink === i ? ' on' : ''}`}
              style={{ background: c }}
              onClick={() => {
                setInk(i);
                haptic(4);
              }}
            />
          ))}
        </div>
        <button
          type="button"
          className={`doodle-toggle${fading ? ' on' : ''}`}
          aria-pressed={fading}
          onClick={() => setFading((f) => !f)}
          title={reducedMotion() ? 'Lines fade away slowly' : undefined}
        >
          Fading ink
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            strokes.current = [];
            kick.current();
            haptic(8);
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}
