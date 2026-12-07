import { rgba } from './canvasKit';
import { makeTrail, shade } from './trailKit';

/** Leaves: small leaves in your colors, flipping and blowing back along the line. */
export const leaves = makeTrail({
  id: 'leaves',
  name: 'Leaves',
  blurb: 'Leaves in your colors, blowing along behind you.',
  rate: 4,
  band: 13,
  tune: (q) => {
    q.vx *= 1.25;
    q.life *= 1.05;
  },
  draw: (ctx, q, a) => {
    ctx.translate(0, Math.sin(q.age * 3.2 + q.ph) * 0.5);
    ctx.rotate(q.rot * 0.5);
    ctx.scale(1, 0.55 + 0.45 * Math.cos(q.rot));
    ctx.fillStyle = rgba(q.c, a);
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.quadraticCurveTo(0, -3.6, 5, 0);
    ctx.quadraticCurveTo(0, 3.6, -5, 0);
    ctx.fill();
    ctx.strokeStyle = rgba(shade(q.c, 0.5), a * 0.8);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(4, 0);
    ctx.stroke();
  },
});
