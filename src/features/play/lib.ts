/* Small shared helpers for Breather: haptics, a synthesized pop, a seeded shuffle, and the puzzle logic. */

/** A light tap on phones that support it. Does nothing elsewhere. */
export function haptic(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let ctx: AudioContext | null = null;

/** A short soft pop, synthesized. Only plays when sound is on; the audio starts on the first tap. */
export function pop(on: boolean, pitch = 1) {
  if (!on) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(90 * pitch, t + 0.09);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.14);
  } catch {
    /* no audio here */
  }
}

/** A short click, for switches and detents. */
export function click(on: boolean, pitch = 1) {
  if (!on) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.02);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = buf;
    filter.type = 'bandpass';
    filter.frequency.value = 2200 * pitch;
    gain.gain.value = 0.5;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  } catch {
    /* no audio here */
  }
}

/** Integer in [0, n). */
export const rand = (n: number, r: () => number = Math.random) => Math.floor(r() * n);

/* ---------- Lights out ---------- */

export const LIGHTS = 5;

/** Tapping a cell flips it and its four neighbors. */
export function press(board: boolean[], i: number, size = LIGHTS): boolean[] {
  const next = board.slice();
  const r = Math.floor(i / size);
  const c = i % size;
  for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const rr = r + dr;
    const cc = c + dc;
    if (rr >= 0 && rr < size && cc >= 0 && cc < size) next[rr * size + cc] = !next[rr * size + cc];
  }
  return next;
}

/** A solvable puzzle: start from all off and make random presses, so undoing them is always possible. */
export function newLights(r: () => number = Math.random, size = LIGHTS): boolean[] {
  for (;;) {
    let b = Array<boolean>(size * size).fill(false);
    const presses = 6 + rand(6, r);
    for (let k = 0; k < presses; k++) b = press(b, rand(size * size, r), size);
    if (b.some(Boolean)) return b;
  }
}

export const solvedLights = (b: boolean[]) => b.every((x) => !x);

/* ---------- Sliding tiles ---------- */

/** 0 is the gap. Solved is 1..8 then the gap. */
export const SOLVED_TILES = [1, 2, 3, 4, 5, 6, 7, 8, 0];

export const solvedTiles = (t: number[]) => t.every((x, i) => x === SOLVED_TILES[i]);

/** Indexes next to the gap that can slide into it. */
export function movable(t: number[], size = 3): number[] {
  const g = t.indexOf(0);
  const r = Math.floor(g / size);
  const c = g % size;
  const out: number[] = [];
  if (r > 0) out.push(g - size);
  if (r < size - 1) out.push(g + size);
  if (c > 0) out.push(g - 1);
  if (c < size - 1) out.push(g + 1);
  return out;
}

/** Slide the tile at i into the gap, if it's next to it. */
export function slide(t: number[], i: number, size = 3): number[] | null {
  if (!movable(t, size).includes(i)) return null;
  const next = t.slice();
  const g = next.indexOf(0);
  [next[g], next[i]] = [next[i], next[g]];
  return next;
}

/** A solvable shuffle: random legal slides from the solved board (never undoing the last one). */
export function newTiles(r: () => number = Math.random, steps = 80): number[] {
  for (;;) {
    let t = SOLVED_TILES.slice();
    let last = -1;
    for (let k = 0; k < steps; k++) {
      const opts = movable(t).filter((i) => i !== last);
      const pick = opts[rand(opts.length, r)];
      last = t.indexOf(0);
      t = slide(t, pick)!;
    }
    if (!solvedTiles(t)) return t;
  }
}

/** Standard 3x3 solvability check: an even number of inversions. */
export function solvable(t: number[]) {
  const xs = t.filter((x) => x !== 0);
  let inv = 0;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (xs[i] > xs[j]) inv++;
  return inv % 2 === 0;
}
