import { rgba } from './canvasKit';
import { makeTrail, shade } from './trailKit';

/** Stardust: fine, twinkling specks in your colors trailing back from the dot. */
export const stardust = makeTrail({
  id: 'stardust',
  name: 'Stardust',
  blurb: 'Fine, twinkling specks that trail behind you.',
  rate: 14,
  band: 10,
  tune: (q) => {
    q.s = 0.5 + Math.random() * 0.8;
  },
  draw: (ctx, q, a) => {
    ctx.fillStyle = rgba(shade(q.c, 0.2), a * (0.5 + 0.5 * Math.sin(q.age * 12 + q.ph)));
    ctx.beginPath();
    ctx.arc(0, 0, q.s, 0, Math.PI * 2);
    ctx.fill();
  },
});
