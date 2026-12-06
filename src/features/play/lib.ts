/* Small shared helpers for Breather: haptics, a synthesized pop, a seeded shuffle, and the puzzle logic. */

/** A light tap on phones that support it. Does nothing elsewhere. */
export function haptic(ms: number | number[] = 8) {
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

/** A soft, steady rain hiss: filtered noise that fades in. Returns a function that fades it out and stops. */
export function rainNoise(): () => void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const a = ctx;
    const len = a.sampleRate * 2;
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    // Brown-ish noise: random steps, gently pulled back to zero.
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    const src = a.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const gain = a.createGain();
    gain.gain.setValueAtTime(0.0001, a.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, a.currentTime + 1.2);
    src.connect(lp).connect(gain).connect(a.destination);
    src.start();
    return () => {
      try {
        gain.gain.cancelScheduledValues(a.currentTime);
        gain.gain.setValueAtTime(gain.gain.value, a.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.5);
        src.stop(a.currentTime + 0.55);
      } catch {
        /* already stopped */
      }
    };
  } catch {
    return () => {};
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

/**
 * Which cells to press to turn every light off, or null if there's no way. Lights out over GF(2): each
 * press is its own inverse and order doesn't matter, so solve the 25×25 system by elimination.
 */
export function solveLights(board: boolean[], size = LIGHTS): number[] | null {
  const n = size * size;
  // Row i: which presses flip cell i, plus the cell's current state as the last column.
  const rows = Array.from({ length: n }, (_, i) => {
    const row = Array<number>(n + 1).fill(0);
    const r = Math.floor(i / size);
    const c = i % size;
    for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && rr < size && cc >= 0 && cc < size) row[rr * size + cc] = 1;
    }
    row[n] = board[i] ? 1 : 0;
    return row;
  });
  const pivotOf: number[] = [];
  let r = 0;
  for (let col = 0; col < n && r < n; col++) {
    const p = rows.findIndex((row, i) => i >= r && row[col] === 1);
    if (p < 0) continue;
    [rows[r], rows[p]] = [rows[p], rows[r]];
    for (let i = 0; i < n; i++) if (i !== r && rows[i][col]) for (let k = col; k <= n; k++) rows[i][k] ^= rows[r][k];
    pivotOf[r] = col;
    r++;
  }
  for (let i = r; i < n; i++) if (rows[i][n]) return null;
  const x = Array<number>(n).fill(0);
  for (let i = 0; i < r; i++) x[pivotOf[i]] = rows[i][n];
  return x.flatMap((v, i) => (v ? [i] : []));
}

/* ---------- Color sort ---------- */

/** Balls per tube. */
export const SORT_DEPTH = 4;

/** Tubes hold color indexes bottom to top. */
export type Tubes = number[][];

/** Can the top ball of `from` go onto `to`: same color on top, or an empty tube with room. */
export function canPour(t: Tubes, from: number, to: number, depth = SORT_DEPTH) {
  if (from === to) return false;
  const a = t[from];
  const b = t[to];
  if (!a.length || b.length >= depth) return false;
  return !b.length || b[b.length - 1] === a[a.length - 1];
}

/** Move one ball (the top one) from `from` to `to`. */
export function pour(t: Tubes, from: number, to: number): Tubes {
  const next = t.map((x) => x.slice());
  next[to].push(next[from].pop()!);
  return next;
}

/** Every tube is empty or full of one color. */
export const solvedSort = (t: Tubes, depth = SORT_DEPTH) =>
  t.every((x) => x.length === 0 || (x.length === depth && x.every((c) => c === x[0])));

/** Breadth-first check that a level can be finished, within a node budget. */
export function sortSolvable(start: Tubes, depth = SORT_DEPTH, budget = 60000): boolean {
  const key = (t: Tubes) =>
    t
      .map((x) => x.join(','))
      .sort()
      .join('|');
  const seen = new Set([key(start)]);
  const queue: Tubes[] = [start];
  for (let q = 0; q < queue.length && seen.size < budget; q++) {
    const t = queue[q];
    if (solvedSort(t, depth)) return true;
    for (let a = 0; a < t.length; a++)
      for (let b = 0; b < t.length; b++)
        if (canPour(t, a, b, depth)) {
          const next = pour(t, a, b);
          const k = key(next);
          if (!seen.has(k)) {
            seen.add(k);
            queue.push(next);
          }
        }
  }
  return false;
}

/** A shuffled level with `colors` full tubes plus two empty ones, checked solvable and not already done. */
export function newSort(colors = 4, r: () => number = Math.random, depth = SORT_DEPTH): Tubes {
  for (;;) {
    const balls = Array.from({ length: colors * depth }, (_, i) => Math.floor(i / depth));
    for (let i = balls.length - 1; i > 0; i--) {
      const j = rand(i + 1, r);
      [balls[i], balls[j]] = [balls[j], balls[i]];
    }
    const tubes: Tubes = Array.from({ length: colors }, (_, i) => balls.slice(i * depth, (i + 1) * depth));
    tubes.push([], []);
    if (!solvedSort(tubes, depth) && sortSolvable(tubes, depth)) return tubes;
  }
}
