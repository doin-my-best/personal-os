import { useEffect, useRef } from 'react';
import type { PlayProps } from './Breather';
import { haptic, reducedMotion } from './lib';

type Ring = { x: number; y: number; t: number; color: string; big: boolean };

const LIFE = 2600; // ms a ripple lasts

/** A calm surface: tap or drag to send out soft rings that fade as they spread. */
export function Ripples(_: PlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rings = useRef<Ring[]>([]);
  const kick = useRef<() => void>(() => {});
  const lastDrop = useRef(0);

  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const css = getComputedStyle(c);
    const palette = ['--accent', '--work', '--family', '--personal'].map((v) => css.getPropertyValue(v).trim() || '#1f6f68');
    (c as HTMLCanvasElement & { palette?: string[] }).palette = palette;
    let raf = 0;
    let running = false;
    let w = 0;
    let h = 0;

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

    function draw(now: number) {
      g.clearRect(0, 0, w, h);
      rings.current = rings.current.filter((r) => now - r.t < LIFE);
      for (const r of rings.current) {
        const k = (now - r.t) / LIFE; // 0 → 1
        const ease = 1 - (1 - k) ** 3;
        const max = (r.big ? 0.55 : 0.32) * Math.max(w, h);
        for (let n = 0; n < 3; n++) {
          const kk = Math.max(0, ease - n * 0.12);
          if (kk <= 0) continue;
          g.beginPath();
          g.arc(r.x, r.y, 6 + kk * max, 0, Math.PI * 2);
          g.strokeStyle = r.color;
          g.globalAlpha = (1 - k) * (0.5 - n * 0.14);
          g.lineWidth = 2.2 - n * 0.5;
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }

    const loop = (now: number) => {
      draw(now);
      if (rings.current.length && !document.hidden) raf = requestAnimationFrame(loop);
      else running = false;
    };
    kick.current = () => {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(loop);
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

  const drop = (e: React.PointerEvent, big: boolean) => {
    const c = canvas.current!;
    const now = performance.now();
    if (!big && now - lastDrop.current < 90) return;
    lastDrop.current = now;
    const r = c.getBoundingClientRect();
    const palette = (c as HTMLCanvasElement & { palette?: string[] }).palette ?? ['#1f6f68'];
    rings.current.push({ x: e.clientX - r.left, y: e.clientY - r.top, t: now, big, color: palette[Math.floor(Math.random() * palette.length)] });
    if (rings.current.length > 60) rings.current.shift();
    if (big) haptic(6);
    if (reducedMotion()) rings.current = rings.current.slice(-3);
    kick.current();
  };

  return (
    <div className="ripples-wrap">
      <canvas
        ref={canvas}
        className="ripples play-surface"
        aria-label="A calm surface. Tap or drag to make ripples."
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drop(e, true);
        }}
        onPointerMove={(e) => e.buttons && drop(e, false)}
      />
    </div>
  );
}
