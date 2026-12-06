import { useEffect, useRef } from 'react';
import type { PlayProps } from './Breather';
import { haptic, rainNoise, reducedMotion } from './lib';

type Drop = { x: number; y: number; r: number; vy: number; trail: number };

/** Big enough to slide; smaller drops just sit on the glass. */
const SLIDE = 4.2;
const MAX = 260;

/** Rain on a window: drops gather, merge, and run down the glass. Tap to add one. */
export function Rain({ sound }: PlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const add = useRef<(x: number, y: number) => void>(() => {});

  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const dark = document.documentElement.dataset.theme === 'dark';
    const slow = reducedMotion() ? 0.35 : 1;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let view: HTMLCanvasElement | null = null; // the blurry world outside
    let raf = 0;
    let last = performance.now();
    const drops: Drop[] = [];

    function paintView() {
      view = document.createElement('canvas');
      view.width = c.width;
      view.height = c.height;
      const v = view.getContext('2d')!;
      v.scale(dpr, dpr);
      const sky = v.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, dark ? '#1d2733' : '#9fb4c7');
      sky.addColorStop(1, dark ? '#2b2a35' : '#d6cfc4');
      v.fillStyle = sky;
      v.fillRect(0, 0, w, h);
      // Out-of-focus lights beyond the glass.
      const glow = dark ? ['#f0b35e', '#e57373', '#6fa8dc', '#f2cf63'] : ['#ffffff', '#f6d8b0', '#c9dcef', '#f3e3c4'];
      for (let i = 0; i < 26; i++) {
        const x = Math.random() * w;
        const y = h * (0.35 + Math.random() * 0.65);
        const r = 10 + Math.random() * 34;
        const grad = v.createRadialGradient(x, y, 0, x, y, r);
        const col = glow[i % glow.length];
        grad.addColorStop(0, col + (dark ? '66' : '88'));
        grad.addColorStop(1, col + '00');
        v.fillStyle = grad;
        v.beginPath();
        v.arc(x, y, r, 0, Math.PI * 2);
        v.fill();
      }
    }

    const spawn = (x: number, y: number, r: number) => {
      drops.push({ x, y, r, vy: 0, trail: 0 });
      if (drops.length > MAX) drops.splice(0, drops.length - MAX);
    };
    add.current = (x, y) => spawn(x, y, 6 + Math.random() * 2.5);

    function step(dt: number) {
      // A light, steady drizzle of tiny drops.
      if (Math.random() < 0.55 * dt * slow) spawn(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.6);
      for (const d of drops) {
        if (d.r >= SLIDE) {
          d.vy = Math.min(2.6 * slow, d.vy + 0.035 * (d.r - SLIDE + 0.6) * slow);
          d.y += d.vy * dt;
          d.x += Math.sin(d.y * 0.05) * 0.08 * dt;
          // Sliding drops leave a few beads behind and lose a little water doing it.
          d.trail += d.vy * dt;
          if (d.trail > 9 + Math.random() * 10) {
            d.trail = 0;
            if (d.r > SLIDE + 0.3) {
              drops.push({ x: d.x + (Math.random() - 0.5) * 2, y: d.y - d.r, r: 0.9 + Math.random() * 0.9, vy: 0, trail: 0 });
              d.r -= 0.12;
            }
          }
        }
      }
      // Merge drops that touch: the bigger one swallows the smaller, keeping the water.
      drops.sort((a, b) => a.y - b.y);
      for (let i = 0; i < drops.length; i++) {
        const a = drops[i];
        if (!a.r) continue;
        for (let j = i + 1; j < drops.length && drops[j].y - a.y < 14; j++) {
          const b = drops[j];
          if (!b.r || Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.85) continue;
          const [big, small] = a.r >= b.r ? [a, b] : [b, a];
          big.r = Math.min(11, Math.sqrt(big.r * big.r + small.r * small.r));
          big.vy = Math.max(big.vy, small.vy);
          small.r = 0;
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) if (!drops[i].r || drops[i].y - drops[i].r > h) drops.splice(i, 1);
    }

    function draw() {
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (view) g.drawImage(view, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const d of drops) {
        // A drop: a slightly darker lens with a bright highlight, like water on glass.
        const grad = g.createRadialGradient(d.x - d.r * 0.3, d.y - d.r * 0.35, d.r * 0.1, d.x, d.y, d.r);
        grad.addColorStop(0, dark ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.75)');
        grad.addColorStop(0.55, dark ? 'rgba(160,180,200,0.18)' : 'rgba(120,140,160,0.18)');
        grad.addColorStop(1, dark ? 'rgba(10,15,25,0.45)' : 'rgba(60,70,90,0.35)');
        g.fillStyle = grad;
        const ry = d.r * (d.vy > 0.4 ? 1.18 : 1);
        g.beginPath();
        g.ellipse(d.x, d.y, d.r, ry, 0, 0, Math.PI * 2);
        g.fill();
        if (d.r > 2.2) {
          // A thin bright rim along the bottom, where light bends through the drop.
          g.beginPath();
          g.ellipse(d.x, d.y, d.r * 0.92, ry * 0.92, 0, Math.PI * 0.15, Math.PI * 0.85);
          g.strokeStyle = dark ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.7)';
          g.lineWidth = Math.max(0.8, d.r * 0.16);
          g.stroke();
          g.beginPath();
          g.arc(d.x - d.r * 0.32, d.y - ry * 0.38, d.r * 0.2, 0, Math.PI * 2);
          g.fillStyle = 'rgba(255,255,255,0.85)';
          g.fill();
        }
      }
    }

    const loop = (now: number) => {
      const dt = Math.min(3, (now - last) / 16.7);
      last = now;
      step(dt);
      draw();
      raf = requestAnimationFrame(loop);
    };

    const size = () => {
      const r = c.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      paintView();
      if (!drops.length) for (let i = 0; i < 110; i++) spawn(Math.random() * w, Math.random() * h, 1 + Math.random() * 3.4);
      draw();
    };
    const ro = new ResizeObserver(size);
    ro.observe(c);
    size();
    const vis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };
    document.addEventListener('visibilitychange', vis);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  // The soft rain sound plays only while sound is on, and fades out when it's turned off or you leave.
  useEffect(() => {
    if (!sound) return;
    return rainNoise();
  }, [sound]);

  return (
    <div className="rain-wrap">
      <canvas
        ref={canvas}
        className="rain play-surface"
        aria-label="Rain on a window. Tap to add a drop."
        onPointerDown={(e) => {
          const r = canvas.current!.getBoundingClientRect();
          add.current(e.clientX - r.left, e.clientY - r.top);
          haptic(5);
        }}
        onPointerMove={(e) => {
          if (!e.buttons || Math.random() > 0.25) return;
          const r = canvas.current!.getBoundingClientRect();
          add.current(e.clientX - r.left, e.clientY - r.top);
        }}
      />
    </div>
  );
}
