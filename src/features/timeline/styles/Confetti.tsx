import { rgba } from './canvasKit';
import { makeTrail } from './trailKit';

/** Confetti: little paper bits in your colors, flipping as a breeze carries them back from the dot. */
export const confetti = makeTrail({
  id: 'confetti',
  name: 'Confetti',
  blurb: 'Paper bits in your colors, caught in a breeze behind you.',
  rate: 6,
  band: 13,
  tune: (q) => {
    q.vx *= 1.25;
    q.life *= 1.05;
  },
  draw: (ctx, q, a) => {
    ctx.rotate(q.rot);
    ctx.scale(1, Math.cos(q.rot * 1.7));
    ctx.fillStyle = rgba(q.c, a);
    ctx.fillRect(-3, -1.6, 6, 3.2);
  },
});
