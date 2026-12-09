import { type RefObject, useEffect, useRef } from 'react';

/* Small helpers shared by the canvas-based timeline styles. */

export type RGB = [number, number, number];

/** A stable pseudo-random number in [0, 1) for an index, so placements don't jump between renders. */
export const seeded = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const cache = new Map<string, RGB>();
let watching = false;

/** Forget resolved colors when the theme or accent changes (both live on the <html> element). */
function watchTheme() {
  if (watching || typeof MutationObserver === 'undefined') return;
  watching = true;
  new MutationObserver(() => cache.clear()).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'style', 'class'],
  });
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => cache.clear());
}

let probe: HTMLSpanElement | null = null;
let pixel: CanvasRenderingContext2D | null = null;

/**
 * Turn any CSS color, including var(--accent-text) or a color-mix(), into [r, g, b] that a canvas can
 * use with its own alpha. Resolved through the page's styles, then read back from a 1px canvas.
 */
export function rgbOf(css: string): RGB {
  watchTheme();
  const hit = cache.get(css);
  if (hit) return hit;
  let out: RGB = [128, 128, 128];
  try {
    if (!probe) {
      probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden';
      document.body.appendChild(probe);
    }
    probe.style.color = '';
    probe.style.color = css;
    const resolved = getComputedStyle(probe).color;
    if (!pixel) {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      pixel = c.getContext('2d', { willReadFrequently: true });
    }
    if (pixel) {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = '#808080';
      pixel.fillStyle = resolved;
      pixel.fillRect(0, 0, 1, 1);
      const d = pixel.getImageData(0, 0, 1, 1).data;
      out = [d[0], d[1], d[2]];
    }
  } catch {
    /* fall back to grey */
  }
  cache.set(css, out);
  return out;
}

export const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`;

export const isDark = () => document.documentElement.dataset.theme === 'dark';

/**
 * Size a canvas to its box at the screen's pixel density and keep drawing it. `draw` gets the context in
 * CSS pixels, the box size, the elapsed seconds, and the frame step (1 at 60fps). When `still` is true it
 * draws one settled frame and stops (redrawing when `key` changes); it also pauses while the page is hidden.
 */
export function useCanvas(
  ref: RefObject<HTMLCanvasElement | null>,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, dt: number) => void,
  still: boolean,
  /** Changes when the inputs change (or the canvas appears), so a still frame gets redrawn and a new canvas starts. */
  key: string,
) {
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let w = 0;
    let h = 0;
    let raf = 0;
    let last = 0;
    // On the page's clock, not this canvas's, so moving to another page picks up mid-motion instead of starting over.
    let t = performance.now() / 1000;

    const size = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const paint = (dt: number) => {
      ctx.clearRect(0, 0, w, h);
      drawRef.current(ctx, w, h, t, dt);
    };
    const tick = (now: number) => {
      const dt = last ? Math.min(3, (now - last) / 16.7) : 1;
      last = now;
      t += dt / 60;
      paint(dt);
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      last = 0;
      if (still) {
        // A settled frame: let particle styles fill in, then hold.
        for (let i = 0; i < 90; i++) {
          t += 1 / 60;
          ctx.clearRect(0, 0, w, h);
          drawRef.current(ctx, w, h, t, 1);
        }
        return;
      }
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };

    size();
    start();
    const ro = new ResizeObserver(() => {
      size();
      if (still) start();
      else paint(0);
    });
    ro.observe(canvas);
    const vis = () => (document.hidden ? cancelAnimationFrame(raf) : start());
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', vis);
    };
  }, [ref, still, key]);
}

/** Spread colors across `n` items in proportion to the shares, interleaved rather than grouped. */
export function spread(mix: { color: string; share: number }[], n: number): string[] {
  if (!mix.length || n <= 0) return [];
  const counts = mix.map((m) => Math.floor(m.share * n));
  let left = n - counts.reduce((a, b) => a + b, 0);
  const order = mix
    .map((m, i) => ({ i, r: m.share * n - Math.floor(m.share * n) }))
    .sort((a, b) => b.r - a.r);
  for (let k = 0; left > 0; k++, left--) counts[order[k % order.length].i]++;
  // Interleave: repeatedly take from whichever color is furthest behind its share.
  const out: string[] = [];
  const used = mix.map(() => 0);
  for (let k = 0; k < n; k++) {
    let best = 0;
    let score = -Infinity;
    mix.forEach((m, i) => {
      if (used[i] >= counts[i]) return;
      const s = counts[i] / n - used[i] / (k + 1);
      if (s > score) {
        score = s;
        best = i;
      }
    });
    used[best]++;
    out.push(mix[best].color);
  }
  return out;
}
