import { useEffect, useRef } from 'react';

/*
 * Figures: little animated people that stand in for the now-dot on the day line. Bold pictograms in the theme
 * color, standing on the line and moving in place. Drawn on one small canvas; the drawing math is ported from
 * the approved mockups (walk, jog, wheelchair, dog, together, hoverboard, motorcycle, and surfing from round two;
 * skateboard, swimming, stroller, and astronaut from round three; the rainy day from round four; parkour from
 * the dive roll variants D and E, alternating every 10 seconds).
 */

export type FigureId = 'walk' | 'jog' | 'parkour' | 'wheelchair' | 'skate' | 'swim' | 'surf' | 'dog' | 'together' | 'hover' | 'moto' | 'stroller' | 'astro' | 'rain';

export const FIGURES: { id: FigureId; name: string; blurb: string }[] = [
  { id: 'walk', name: 'Walking', blurb: 'Someone strolling along your line, right at now.' },
  { id: 'jog', name: 'Jogging', blurb: 'A jogger keeping pace with your day.' },
  { id: 'parkour', name: 'Parkour!', blurb: 'A runner who throws in a kong vault or a forward roll now and then.' },
  { id: 'wheelchair', name: 'Wheelchair', blurb: 'Rolling along, with a wheelie every so often.' },
  { id: 'skate', name: 'Skateboard', blurb: 'Cruising your line, with the odd ollie.' },
  { id: 'swim', name: 'Swimming', blurb: 'Swimming laps along your line.' },
  { id: 'surf', name: 'Surfing', blurb: 'Riding your line like a wave.' },
  { id: 'dog', name: 'Walking the dog', blurb: 'Out for a walk with a good dog.' },
  { id: 'together', name: 'Together', blurb: 'Two people walking hand in hand.' },
  { id: 'hover', name: 'Hoverboard', blurb: 'Floating along on a hoverboard.' },
  { id: 'moto', name: 'Motorcycle', blurb: 'Tucked low on a sport bike.' },
  { id: 'stroller', name: 'Stroller', blurb: 'Out for a walk with the stroller.' },
  { id: 'astro', name: 'Astronaut', blurb: 'An astronaut doing the slow moon bounce.' },
  { id: 'rain', name: 'Rainy day', blurb: 'Walking along under an umbrella, rain or shine.' },
];

export const FIGURE_IDS = FIGURES.map((f) => f.id);
export const isFigure = (id: string | undefined | null): id is FigureId => !!id && (FIGURE_IDS as string[]).includes(id);

/** The room a figure needs above the line, in px, so nothing clips. */
export const FIGURE_ROOM = 32;
/** The canvas size and where "now" sits inside it. Wide enough for the parkour vault block and the rain. */
const W = 112;
const H = 48;
const CX = 42;
const LINE = 40;

/* ---------- Pictogram parts ---------- */

const TH = 3.6;
const HEAD = 3.7;
const LEG = 6.4;
const ARM = 5.2;
const TORSO = 10;
const HIP_STAND = LEG * 2 * 0.97;
const PI = Math.PI;

type Ctx = CanvasRenderingContext2D;
type Pose = { lean?: number; nod?: number; l1: number[]; l2: number[]; a1: number[]; a2: number[]; noHead?: boolean };

const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function seg(x: Ctx, a: number[], ang: number, len: number) {
  const b = [a[0] + Math.sin(ang) * len, a[1] + Math.cos(ang) * len];
  x.moveTo(a[0], a[1]);
  x.lineTo(b[0], b[1]);
  return b;
}
function limb(x: Ctx, a: number[], t: number, k: number, len: number) {
  const m = seg(x, a, t, len);
  return seg(x, m, t + k, len);
}

/** A standing figure with its hip at (0, 0). Returns where the hands and head ended up. */
function fig(x: Ctx, p: Pose, s = 1) {
  x.save();
  x.scale(s, s);
  x.lineWidth = TH;
  x.beginPath();
  const lean = p.lean ?? 0;
  const top = [Math.sin(lean) * TORSO, -Math.cos(lean) * TORSO];
  x.moveTo(0, 0);
  x.lineTo(top[0], top[1]);
  limb(x, [0, 0], p.l1[0], p.l1[1], LEG);
  limb(x, [0, 0], p.l2[0], p.l2[1], LEG);
  const sh = [top[0] * 0.88, top[1] * 0.88];
  const h1 = limb(x, sh, p.a1[0], p.a1[1], ARM);
  const h2 = limb(x, sh, p.a2[0], p.a2[1], ARM);
  x.stroke();
  const hd = [top[0] * 1.38, top[1] * 1.38];
  if (!p.noHead) {
    x.beginPath();
    x.arc(hd[0], hd[1], HEAD, 0, 7);
    x.fill();
  }
  x.restore();
  return { h1: [h1[0] * s, h1[1] * s], h2: [h2[0] * s, h2[1] * s], head: [hd[0] * s, hd[1] * s] };
}

const gait = (t: number, amp: number, knee: number, arm: number): Pose => {
  const a = Math.sin(t) * amp;
  const b = -a;
  return {
    l1: [a, -Math.max(0, Math.sin(t + 1.7)) * knee],
    l2: [b, -Math.max(0, Math.sin(t + PI + 1.7)) * knee],
    a1: [-a * arm, 0.5 + arm * 0.6],
    a2: [-b * arm, 0.5 + arm * 0.6],
  };
};
const runPose = (t: number): Pose => ({ ...gait(t, 0.8, 1.5, 1), lean: 0.25, a1: [-Math.sin(t) + 0.3, 1.7], a2: [Math.sin(t) + 0.3, 1.7] });

function speed(x: Ctx, cx: number, y: number, t: number, n: number) {
  x.save();
  x.globalAlpha = 0.3;
  x.lineWidth = 1.4;
  for (let i = 0; i < n; i++) {
    const ph = (t * 70 + i * 29) % 46;
    x.beginPath();
    x.moveTo(cx - 18 - ph, y - i * 5);
    x.lineTo(cx - 11 - ph, y - i * 5);
    x.stroke();
  }
  x.restore();
}

/* ---------- Parkour: run, and every 10 seconds a move, taking turns between a kong vault and a forward roll ----------
   Every curve here is a smooth spline and every pose change a smooth blend, so nothing snaps between keyframes. */

const PIV = TORSO * 0.45;
const STAND = LEG * 2 * 0.97 + PIV;
type PPose = { lean: number; hd: number; l1: number[]; l2: number[]; a1: number[]; a2: number[] };
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smoother = (v: number) => {
  v = clamp01(v);
  return v * v * v * (v * (v * 6 - 15) + 10);
};
/** 0 before a, rising to 1 by b, holding until c, falling back to 0 by d. */
const win = (u: number, a: number, b: number, c: number, d: number) => smoother((u - a) / (b - a)) * (1 - smoother((u - c) / (d - c)));
/** A monotone cubic spline through [u, value] points: smooth, and never overshoots. */
function mono(pts: number[][]) {
  const n = pts.length;
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const al = m[i] / d[i];
    const be = m[i + 1] / d[i];
    const sq = al * al + be * be;
    if (sq > 9) {
      const k = 3 / Math.sqrt(sq);
      m[i] = k * al * d[i];
      m[i + 1] = k * be * d[i];
    }
  }
  return (u: number) => {
    if (u <= xs[0]) return ys[0];
    if (u >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (u > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const q = (u - xs[i]) / h;
    const q2 = q * q;
    const q3 = q2 * q;
    return (2 * q3 - 3 * q2 + 1) * ys[i] + (q3 - 2 * q2 + q) * h * m[i] + (-2 * q3 + 3 * q2) * ys[i + 1] + (q3 - q2) * h * m[i + 1];
  };
}
const mixPose = (A: PPose, B: PPose, k: number): PPose => ({
  lean: lerp(A.lean, B.lean, k),
  hd: lerp(A.hd, B.hd, k),
  l1: A.l1.map((v, i) => lerp(v, B.l1[i], k)),
  l2: A.l2.map((v, i) => lerp(v, B.l2[i], k)),
  a1: A.a1.map((v, i) => lerp(v, B.a1[i], k)),
  a2: A.a2.map((v, i) => lerp(v, B.a2[i], k)),
});
const pkRun = (t: number): PPose => {
  const a = Math.sin(t) * 0.8;
  return {
    lean: 0.25,
    hd: 0,
    l1: [a, -Math.max(0, Math.sin(t + 1.7)) * 1.5],
    l2: [-a, -Math.max(0, Math.sin(t + PI + 1.7)) * 1.5],
    a1: [-Math.sin(t) + 0.3, 1.7],
    a2: [Math.sin(t) + 0.3, 1.7],
  };
};
const PK: Record<string, PPose> = {
  takeoff: { lean: 0.35, hd: 0, l1: [0.5, -1.3], l2: [-0.9, -0.3], a1: [1.6, 0.1], a2: [1.4, 0.1] },
  reach: { lean: 0.05, hd: 0, l1: [-0.5, -0.3], l2: [-0.8, -0.2], a1: [1.2, 0], a2: [1.1, 0] },
  tuck: { lean: 0.05, hd: 0, l1: [2.3, -2.4], l2: [2.1, -2.25], a1: [0.75, 0.05], a2: [0.65, 0.05] },
  extend: { lean: 0.15, hd: 0, l1: [1.2, -0.5], l2: [0.9, -0.7], a1: [-0.6, 0.4], a2: [-0.85, 0.4] },
  land: { lean: 0.45, hd: 0, l1: [1, -1.9], l2: [0.25, -1.35], a1: [1.2, 0.55], a2: [0.9, 0.6] },
  dive: { lean: 0.3, hd: 0.15, l1: [-0.35, -0.3], l2: [-0.75, -0.25], a1: [1.55, 0], a2: [1.45, 0] },
  ball: { lean: 0.95, hd: 1.05, l1: [1.75, -2.35], l2: [1.55, -2.25], a1: [0.35, -0.9], a2: [0.15, -0.85] },
  open: { lean: 0.4, hd: 0.1, l1: [1.15, -2.1], l2: [0.4, -1.5], a1: [1.3, 0.5], a2: [1, 0.55] },
};
type Blend = [keyof typeof PK, number, number, number, number];
/** The kong vault: hands land on the block, knees tuck through, and he lands once it's behind him. */
const KONG = {
  d: 1,
  block: { h: 13, w: 10, v: 145, at: 6, plantU: 0.42, releaseU: 0.5, handIn: 2 },
  y: mono([[0, -1], [0.24, -1], [0.3, -1], [0.36, 7], [0.42, 5], [0.5, 11], [0.57, 9], [0.66, -3.5], [0.75, -1], [1, -1]]),
  rot: mono([[0, 0], [0.24, 0], [0.3, 0.4], [0.36, 0.85], [0.42, 1.1], [0.5, 0.85], [0.57, 0.42], [0.66, 0.15], [0.77, 0], [1, 0]]),
  blends: [
    ['takeoff', 0.22, 0.28, 0.31, 0.36],
    ['reach', 0.31, 0.36, 0.42, 0.46],
    ['tuck', 0.42, 0.47, 0.54, 0.59],
    ['extend', 0.54, 0.59, 0.62, 0.67],
    ['land', 0.62, 0.67, 0.71, 0.83],
  ] as Blend[],
};
/** The forward roll: a dive to the hands, a tight ball that rolls along the line, and up into a run. */
const ROLL = {
  d: 1.15,
  y: mono([[0, -1], [0.2, -1], [0.27, 2.5], [0.34, 1], [0.84, -3], [0.92, -1], [1, -1]]),
  rot: mono([[0, 0], [0.2, 0], [0.3, 0.45], [0.38, 0.95], [0.47, 2.1], [0.57, 3.5], [0.67, 4.8], [0.76, 5.75], [0.86, 2 * PI], [1, 2 * PI]]),
  ground: [0.3, 0.38, 0.8, 0.88],
  blends: [
    ['dive', 0.18, 0.26, 0.3, 0.36],
    ['ball', 0.3, 0.4, 0.68, 0.78],
    ['open', 0.7, 0.78, 0.84, 0.95],
  ] as Blend[],
};

/** Joint positions for a pose, hip at (0, 0). */
function pkPoints(p: PPose) {
  const top = [Math.sin(p.lean) * TORSO, -Math.cos(p.lean) * TORSO];
  const sh = [top[0] * 0.88, top[1] * 0.88];
  const limbPts = (a: number[], t1: number, k: number, len: number) => {
    const m = [a[0] + Math.sin(t1) * len, a[1] + Math.cos(t1) * len];
    return [a, m, [m[0] + Math.sin(t1 + k) * len, m[1] + Math.cos(t1 + k) * len]];
  };
  const ha = p.lean + p.hd;
  return {
    top,
    sh,
    L1: limbPts([0, 0], p.l1[0], p.l1[1], LEG),
    L2: limbPts([0, 0], p.l2[0], p.l2[1], LEG),
    A1: limbPts(sh, p.a1[0], p.a1[1], ARM),
    A2: limbPts(sh, p.a2[0], p.a2[1], ARM),
    head: [sh[0] + Math.sin(ha) * (HEAD + 2.2), sh[1] - Math.cos(ha) * (HEAD + 2.2)],
  };
}
/** Bends an arm from the shoulder so the hand lands on a target (both in the figure's own frame). */
function reachTo(s: number[], h: number[]) {
  const dx = h[0] - s[0];
  const dy = h[1] - s[1];
  const d = Math.min(Math.hypot(dx, dy), 2 * ARM * 0.999);
  const al = Math.acos(d / (2 * ARM));
  return [Math.atan2(dx, dy) + al, -2 * al];
}
/** How high the pivot must sit for the body's lowest point to rest on the line. */
function restHeight(p: PPose, rot: number) {
  const P = pkPoints(p);
  const list: [number[], number][] = [
    [[0, 0], TH / 2],
    [P.top, TH / 2],
    [P.head, HEAD],
  ];
  for (const s of [P.L1, P.L2, P.A1, P.A2]) for (const q of s.slice(1)) list.push([q, TH / 2]);
  let best = -Infinity;
  for (const [q, r] of list) best = Math.max(best, q[0] * Math.sin(rot) + (q[1] + PIV) * Math.cos(rot) + r);
  return best;
}

function parkour(x: Ctx, t: number, cx: number, line: number) {
  const P = 10;
  const vault = Math.floor(t / P) % 2 === 0;
  const c = t % P;
  const bob = Math.abs(Math.sin(t * 9)) * 2;
  let pose = pkRun(t * 9);
  let y = STAND - 1 - bob;
  let rot = 0;
  if (vault) {
    const K = KONG;
    const B = K.block;
    const u = (c - (P - K.d)) / K.d;
    // The block slides in from the right, timed so the hands meet it.
    const bx = cx + B.at - (u - B.plantU) * K.d * B.v;
    if (bx < W && bx > -B.w) {
      x.save();
      x.globalAlpha = 0.85;
      x.fillRect(bx, line - B.h, B.w, B.h);
      x.restore();
    }
    if (u >= 0 && u <= 1) {
      y = STAND + K.y(u) - bob * (1 - win(u, 0.16, 0.28, 0.71, 0.83));
      rot = K.rot(u);
      for (const [k, a, b, cc, d] of K.blends) pose = mixPose(pose, PK[k], win(u, a, b, cc, d));
      // Hands ride the block while they're on it.
      const hk = win(u, B.plantU - 0.07, B.plantU - 0.01, B.releaseU - 0.02, B.releaseU + 0.05);
      if (hk > 0) {
        const dx = bx + B.handIn - cx;
        const dy = line - B.h - (line - y);
        const local = [dx * Math.cos(rot) + dy * Math.sin(rot), -dx * Math.sin(rot) + dy * Math.cos(rot) - PIV];
        const sh = pkPoints(pose).sh;
        const r1 = reachTo(sh, [local[0] + 0.8, local[1]]);
        const r2 = reachTo(sh, [local[0] - 0.8, local[1]]);
        pose = { ...pose, a1: pose.a1.map((v, i) => lerp(v, r1[i], hk)), a2: pose.a2.map((v, i) => lerp(v, r2[i], hk)) };
      }
    }
  } else {
    const R = ROLL;
    const u = (c - (P - R.d)) / R.d;
    if (u >= 0 && u <= 1) {
      rot = R.rot(u);
      for (const [k, a, b, cc, d] of R.blends) pose = mixPose(pose, PK[k], win(u, a, b, cc, d));
      const free = STAND + R.y(u) - bob * (1 - win(u, 0.14, 0.22, 0.88, 0.97));
      y = lerp(free, restHeight(pose, rot), win(u, R.ground[0], R.ground[1], R.ground[2], R.ground[3]));
    }
  }
  const P2 = pkPoints(pose);
  x.save();
  x.translate(cx, line - y);
  x.rotate(rot);
  x.translate(0, PIV);
  x.lineWidth = TH;
  x.beginPath();
  for (const s of [P2.L1, P2.L2, P2.A1, P2.A2, [[0, 0], P2.top]]) {
    x.moveTo(s[0][0], s[0][1]);
    for (const q of s.slice(1)) x.lineTo(q[0], q[1]);
  }
  x.stroke();
  x.beginPath();
  x.arc(P2.head[0], P2.head[1], HEAD, 0, 7);
  x.fill();
  x.restore();
}

/* ---------- Everyone else ---------- */

export function draw(x: Ctx, id: FigureId, t: number, cx: number, line: number) {
  switch (id) {
    case 'walk': {
      x.save();
      x.translate(cx, line - HIP_STAND - Math.abs(Math.sin(t * 6)) * 0.6);
      fig(x, gait(t * 6, 0.45, 0.55, 0.8));
      x.restore();
      break;
    }
    case 'jog': {
      x.save();
      x.translate(cx, line - HIP_STAND + 1 - Math.abs(Math.sin(t * 9)) * 2);
      fig(x, runPose(t * 9));
      x.restore();
      break;
    }
    case 'parkour':
      parkour(x, t, cx, line);
      break;
    case 'wheelchair': {
      const P = 10;
      const c = t % P;
      const wh = c > P - 1.6 ? Math.sin(((c - (P - 1.6)) / 1.6) * PI) * 0.5 : 0;
      const bob = Math.sin(t * 5) * 0.3;
      x.save();
      x.translate(cx - 3, line - 6.5);
      x.rotate(-wh);
      const rr = 6.5;
      const ang = t * 4.5;
      x.lineWidth = 2.6;
      x.beginPath();
      x.arc(0, 0, rr, 0, 7);
      x.stroke();
      x.lineWidth = 1.4;
      x.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = ang + i * 2.09;
        x.moveTo(0, 0);
        x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      x.stroke();
      x.lineWidth = 2.4;
      x.beginPath();
      x.arc(11, 4.5, 2, 0, 7);
      x.stroke();
      x.lineWidth = TH;
      x.beginPath();
      x.moveTo(-3, -10);
      x.lineTo(-3, -1.5);
      x.lineTo(8, -1.5);
      x.lineTo(11, 2.5);
      x.stroke();
      x.beginPath();
      x.moveTo(-1, -3);
      x.lineTo(-1, -14 + bob);
      x.moveTo(-1, -3);
      x.lineTo(7, -3.5);
      x.lineTo(8, 4);
      x.moveTo(-1, -11 + bob);
      x.lineTo(4, -6);
      x.lineTo(1.5, -2 + Math.sin(t * 4.5) * 1.5);
      x.stroke();
      x.beginPath();
      x.arc(-0.5, -18.5 + bob, HEAD, 0, 7);
      x.fill();
      x.restore();
      break;
    }
    case 'skate': {
      const P = 9;
      const c = t % P;
      const J = 1;
      const inJ = c > P - J;
      const k = inJ ? (c - (P - J)) / J : 0;
      const j = inJ ? Math.sin(k * PI) * 10 : 0;
      const tilt = inJ ? Math.sin(k * PI * 2) * -0.22 : 0;
      const sway = Math.sin(t * 1.7);
      const pump = Math.sin(t * 3.4);
      x.save();
      x.translate(cx, line - 3.2 - j);
      x.save();
      x.rotate(tilt);
      x.lineWidth = 2.6;
      x.beginPath();
      x.moveTo(-7, 0);
      x.lineTo(7, 0);
      x.stroke();
      x.beginPath();
      x.arc(-4.5, 2.3, 1.4, 0, 7);
      x.arc(4.5, 2.3, 1.4, 0, 7);
      x.fill();
      x.restore();
      const crouch = inJ ? 1.1 * Math.sin(k * PI) : 0.45 + 0.15 * pump;
      x.translate(sway * 0.7, -1.6 - HIP_STAND * (1 - crouch * 0.28));
      fig(x, {
        lean: 0.18 + sway * 0.08,
        l1: [0.45 + crouch * 0.45, -crouch * 1.3],
        l2: [-0.5 + crouch * 0.35, -crouch * 1.05],
        a1: [1.9 + sway * 0.3, 0.35 + sway * 0.2],
        a2: [-1.6 - sway * 0.3, -0.45],
      });
      x.restore();
      speed(x, cx, line - 4, t, 2);
      break;
    }
    case 'swim': {
      const s = t * 3.2;
      const roll = Math.sin(s);
      x.save();
      x.translate(cx, line);
      x.lineWidth = TH;
      x.beginPath();
      x.moveTo(-11, 1.2);
      x.lineTo(3, 0.4);
      x.stroke();
      const kick = Math.sin(t * 12) * 1.6;
      x.beginPath();
      x.moveTo(-11, 1.2);
      x.lineTo(-18, 1.2 + kick);
      x.moveTo(-11, 1.2);
      x.lineTo(-18, 1.2 - kick);
      x.stroke();
      const armA = s % (PI * 2);
      const reach = (a: number): [number, number, boolean] => {
        const over = Math.sin(a) > 0;
        return [3 + Math.cos(a) * -8.5, over ? -Math.sin(a) * 6.5 : -Math.sin(a) * 1.2, over];
      };
      [armA, armA + PI].forEach((a) => {
        const [ex, ey, over] = reach(a);
        x.save();
        x.globalAlpha = over ? 1 : 0.35;
        x.beginPath();
        x.moveTo(2.5, 0);
        x.quadraticCurveTo((2.5 + ex) / 2, over ? ey - 2.5 : ey + 1, ex, ey);
        x.stroke();
        x.restore();
      });
      x.beginPath();
      x.arc(6.6, -1.2 + roll * 0.4, HEAD, 0, 7);
      x.fill();
      x.lineWidth = 1.3;
      x.globalAlpha = 0.55;
      const sp = (t * 1.6) % 1;
      [
        [-19, 0],
        [-21, -1],
      ].forEach(([sx, sy], i) => {
        const q = (sp + i * 0.5) % 1;
        x.beginPath();
        x.moveTo(sx - q * 3, sy - q * 4);
        x.lineTo(sx - q * 3 - 1.2, sy - q * 4 - 1.6);
        x.stroke();
      });
      const sk = (t * 0.9) % 1;
      x.globalAlpha = 0.4 * (1 - sk);
      x.beginPath();
      x.moveTo(9, -0.2);
      x.quadraticCurveTo(12 + sk * 4, -2.2, 15 + sk * 6, -0.2);
      x.stroke();
      x.restore();
      break;
    }
    case 'surf': {
      const bob = Math.sin(t * 2.6) * 1.2;
      const tl = Math.sin(t * 2.6 + 0.6) * 0.07;
      const sway = Math.sin(t * 1.6);
      x.save();
      x.translate(cx, line - 1.6 + bob * 0.4);
      x.rotate(tl);
      x.beginPath();
      x.ellipse(0, 0, 13, 2.2, 0, 0, 7);
      x.fill();
      x.translate(sway, -2);
      x.translate(0, -HIP_STAND * 0.86);
      fig(x, { lean: 0.12 + sway * 0.06, l1: [0.65, -0.75], l2: [-0.6, 0.7], a1: [2.1 + sway * 0.2, 0.25], a2: [-1.9 - sway * 0.2, -0.3] });
      x.restore();
      x.save();
      x.globalAlpha = 0.4;
      x.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) {
        const p = (t * 1.2 + i / 4) % 1;
        x.beginPath();
        x.arc(cx - 16 - p * 22, line - 1 - Math.sin(p * PI) * 3, 1, 0, 7);
        x.stroke();
      }
      x.restore();
      break;
    }
    case 'dog': {
      // The dog leads, out in front, with the leash running forward from the walker's hand.
      x.save();
      x.translate(cx, line - HIP_STAND);
      const f = fig(x, { ...gait(t * 6, 0.45, 0.55, 0.8), a1: [1.05, 0.2] });
      x.restore();
      const d = cx + 21;
      const dy = line - 6.2;
      const tr = t * 14;
      const hand = [cx + f.h1[0], line - HIP_STAND + f.h1[1]];
      x.save();
      x.globalAlpha = 0.6;
      x.lineWidth = 1.3;
      x.beginPath();
      x.moveTo(hand[0], hand[1]);
      x.quadraticCurveTo((hand[0] + d) / 2 + 1, dy - 1, d + 3.6, dy - 2.4);
      x.stroke();
      x.restore();
      // Body, head, and snout.
      x.beginPath();
      x.ellipse(d, dy, 5.8, 3, 0, 0, 7);
      x.fill();
      x.beginPath();
      x.arc(d + 6, dy - 3.4, 2.6, 0, 7);
      x.fill();
      x.beginPath();
      x.ellipse(d + 8.5, dy - 2.6, 2, 1.25, 0.1, 0, 7);
      x.fill();
      // A floppy ear hanging off the back of the head, set apart by a thin gap, and an eye.
      x.save();
      x.globalCompositeOperation = 'destination-out';
      x.lineWidth = 0.9;
      x.beginPath();
      x.ellipse(d + 4.6, dy - 2.6, 1.3, 2.3, 0.35, 0, 7);
      x.stroke();
      x.beginPath();
      x.arc(d + 7, dy - 4.1, 0.65, 0, 7);
      x.fill();
      x.restore();
      x.beginPath();
      x.ellipse(d + 4.6, dy - 2.6, 1.1, 2.1, 0.35, 0, 7);
      x.fill();
      // Legs and a wagging tail.
      x.lineWidth = 2.6;
      x.beginPath();
      x.moveTo(d - 3.5, dy + 1.5);
      x.lineTo(d - 3.5 + Math.sin(tr) * 1.8, line);
      x.moveTo(d + 3.5, dy + 1.5);
      x.lineTo(d + 3.5 - Math.sin(tr) * 1.8, line);
      x.moveTo(d - 5.6, dy - 1);
      x.lineTo(d - 8.5, dy - 5 + Math.sin(t * 16) * 1.8);
      x.stroke();
      break;
    }
    case 'together': {
      x.save();
      x.translate(cx, line - HIP_STAND);
      fig(x, { ...gait(t * 6, 0.45, 0.55, 0.8), a2: [-0.42, 0.12] });
      x.restore();
      x.save();
      x.translate(cx - 12, line - HIP_STAND + 0.4);
      fig(x, { ...gait(t * 6 + 0.8, 0.45, 0.55, 0.8), a1: [0.42, -0.12] });
      x.restore();
      break;
    }
    case 'hover': {
      const bob = Math.sin(t * 3.6) * 1.8;
      x.save();
      x.translate(cx, line - 7 + bob);
      x.beginPath();
      x.roundRect(-10, -1.6, 20, 3.4, 1.7);
      x.fill();
      x.save();
      x.globalAlpha = 0.3 + 0.2 * Math.sin(t * 22);
      x.beginPath();
      x.ellipse(-5, 4, 3.6, 1.1, 0, 0, 7);
      x.ellipse(5, 4, 3.6, 1.1, 0, 0, 7);
      x.fill();
      x.restore();
      x.translate(0, -1.8 - HIP_STAND * 0.97);
      fig(x, { lean: 0.08, l1: [0.28, -0.15], l2: [-0.28, 0.15], a1: [1, 0.4], a2: [-0.7, -0.5] });
      x.restore();
      speed(x, cx, line - 7, t, 2);
      break;
    }
    case 'moto': {
      const v = Math.sin(t * 34) * 0.35;
      x.save();
      x.translate(cx, line - 5.5 + v);
      const sp = t * 16;
      [
        [-9, 5.5],
        [9, 5.5],
      ].forEach(([wx, rr]) => {
        x.lineWidth = 3.2;
        x.beginPath();
        x.arc(wx, 0, rr, 0, 7);
        x.stroke();
        x.lineWidth = 1.2;
        x.beginPath();
        x.moveTo(wx, 0);
        x.lineTo(wx + Math.cos(sp) * rr, Math.sin(sp) * rr);
        x.moveTo(wx, 0);
        x.lineTo(wx - Math.cos(sp) * rr, -Math.sin(sp) * rr);
        x.stroke();
      });
      x.beginPath();
      x.moveTo(-12, -3);
      x.lineTo(-5, -5.5);
      x.lineTo(2, -6.5);
      x.lineTo(8, -10);
      x.quadraticCurveTo(13, -8, 12.5, -3);
      x.lineTo(6, -1);
      x.lineTo(-3, -1);
      x.closePath();
      x.fill();
      x.lineWidth = TH;
      x.beginPath();
      x.moveTo(-4, -8);
      x.lineTo(5, -12.5);
      x.moveTo(-4, -8);
      x.lineTo(1, -4.5);
      x.lineTo(-1, -1);
      x.moveTo(3, -11.5);
      x.lineTo(8, -9);
      x.stroke();
      x.beginPath();
      x.arc(7.5, -14.5, HEAD + 0.6, 0, 7);
      x.fill();
      x.restore();
      speed(x, cx, line - 4, t, 3);
      break;
    }
    case 'stroller': {
      x.save();
      x.translate(cx - 6, line - HIP_STAND);
      fig(x, { ...gait(t * 6, 0.42, 0.5, 0), a1: [1.25, -0.2], a2: [1.3, -0.25] });
      x.restore();
      x.save();
      x.translate(cx + 8, line - 6.5);
      x.lineWidth = 2.4;
      x.beginPath();
      x.moveTo(-6, -6);
      x.lineTo(-9.5, -10.5);
      x.stroke();
      x.beginPath();
      x.moveTo(-6, -6);
      x.lineTo(7, -6);
      x.quadraticCurveTo(8, 1, 1, 1);
      x.lineTo(-5, 1);
      x.closePath();
      x.fill();
      x.beginPath();
      x.moveTo(1, -6);
      x.quadraticCurveTo(2, -14, 9, -11.5);
      x.lineTo(7, -6);
      x.closePath();
      x.globalAlpha = 0.75;
      x.fill();
      x.globalAlpha = 1;
      x.lineWidth = 2;
      [-3.5, 4.5].forEach((wx) => {
        x.beginPath();
        x.arc(wx, 4, 2.4, 0, 7);
        x.stroke();
        x.beginPath();
        x.moveTo(wx, 4);
        x.lineTo(wx + Math.cos(t * 7) * 2.4, 4 + Math.sin(t * 7) * 2.4);
        x.stroke();
      });
      x.restore();
      break;
    }
    case 'astro': {
      const P = 1.9;
      const ph = (t % P) / P;
      const h = Math.sin(ph * PI) * 9;
      const fl = Math.sin(ph * PI);
      x.save();
      x.translate(cx, line - HIP_STAND * 0.92 - h);
      const leg = fl * 0.55;
      x.lineWidth = TH + 1.4;
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(1.2, -TORSO);
      x.stroke();
      x.lineWidth = TH + 0.8;
      x.beginPath();
      limb(x, [0, 0], 0.15 + leg, -0.25 - leg * 0.6, LEG * 0.95);
      limb(x, [0, 0], -0.35 - leg * 0.3, 0.2, LEG * 0.95);
      limb(x, [1, -8], 1.25 + fl * 0.5, 0.3, ARM);
      limb(x, [1, -8], -1 + fl * 0.4, -0.3, ARM);
      x.stroke();
      x.beginPath();
      x.roundRect(-4.6, -10.5, 3.4, 7.5, 1.2);
      x.fill();
      x.lineWidth = 2;
      x.beginPath();
      x.arc(2.4, -15, 4.6, 0, 7);
      x.stroke();
      x.beginPath();
      x.arc(2.4, -15, 4.6, -0.3, 1.5);
      x.lineTo(2.4, -15);
      x.closePath();
      x.globalAlpha = 0.55;
      x.fill();
      x.restore();
      x.save();
      x.globalAlpha = 0.35 * (1 - Math.min(1, ph * 3));
      x.beginPath();
      x.arc(cx - 3, line, 2 + ph * 10, PI, 0);
      x.lineWidth = 1.2;
      x.stroke();
      x.restore();
      x.save();
      x.globalAlpha = 0.25;
      for (let i = 0; i < 3; i++) {
        x.beginPath();
        x.arc(cx - 26 + i * 20, line - 30 + (i % 2) * 6, 0.9, 0, 7);
        x.fill();
      }
      x.restore();
      break;
    }
    case 'rain': {
      const hipY = line - HIP_STAND;
      x.save();
      x.translate(cx, hipY);
      const p = fig(x, { ...gait(t * 5, 0.38, 0.45, 0.5), a2: [2.35, 1.1] });
      x.restore();
      const hx = p.h2[0] + 1;
      const hy = p.h2[1];
      const top = hipY - TORSO * 1.38 - HEAD - 2.5;
      const cw = 12;
      const ux = cx + hx;
      x.lineWidth = 1.8;
      x.beginPath();
      x.moveTo(ux, hipY + hy + 1.5);
      x.lineTo(ux, top);
      x.stroke();
      x.beginPath();
      x.moveTo(ux, hipY + hy + 1.5);
      x.quadraticCurveTo(ux + 0.2, hipY + hy + 3.6, ux - 1.8, hipY + hy + 3);
      x.stroke();
      x.beginPath();
      x.moveTo(ux - cw, top);
      x.quadraticCurveTo(ux, top - 13, ux + cw, top);
      x.quadraticCurveTo(ux + cw * 0.66, top - 2, ux + cw * 0.33, top);
      x.quadraticCurveTo(ux, top - 2, ux - cw * 0.33, top);
      x.quadraticCurveTo(ux - cw * 0.66, top - 2, ux - cw, top);
      x.fill();
      x.save();
      // A light, steady rain: evenly spaced columns, the same gentle slant and speed everywhere, two drops a
      // column, half a fall apart. Drops that reach the umbrella stop on it; the rest fall to the line.
      x.lineWidth = 1;
      x.globalAlpha = 0.38;
      const domeY = (xx: number) => {
        const u = (xx - ux) / cw;
        return top - (1 - u * u) * 6.5;
      };
      const SPAN = 22;
      const GAP = 5.5;
      const FALL = line + 6;
      for (let col = -SPAN; col <= SPAN; col += GAP) {
        for (let k = 0; k < 2; k++) {
          // Columns start at staggered heights so the drops never fall in rows.
          const phase = (t * 0.9 + k * 0.5 + ((col + SPAN) / GAP) * 0.37) % 1;
          const yy = phase * FALL - 4;
          const xx = ux + col - phase * 2.5;
          const under = Math.abs(xx - ux) < cw;
          const stop = under ? domeY(xx) - 0.5 : line;
          if (yy + 3 >= stop) continue;
          x.beginPath();
          x.moveTo(xx, yy);
          x.lineTo(xx - 0.6, Math.min(yy + 3, stop));
          x.stroke();
        }
      }
      x.restore();
      break;
    }
  }
}

/** A good still frame for each figure: mid-stride, wheels down, board flat. */
const STILL_T: Partial<Record<FigureId, number>> = { swim: 0.45, astro: 0.5, rain: 0.4 };

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * One figure on its own small canvas. `still` draws a single pose (Animate off, reduced motion, previews).
 * The canvas is positioned by its parent so that (CX, LINE) lands on the now-point.
 */
export function FigureCanvas({ id, still, className, style }: { id: FigureId; still?: boolean; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = W * dpr;
    cv.height = H * dpr;
    const paint = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const color = getComputedStyle(cv).color;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = 1;
      draw(ctx, id, t, CX, LINE);
    };
    if (still || reducedMotion()) {
      paint(STILL_T[id] ?? 0.3);
      return;
    }
    let raf = 0;
    // The page's clock, so a figure keeps its step when you move between pages.
    let start = 0;
    let pausedAt = 0;
    const tick = (now: number) => {
      paint((now - start) / 1000);
      raf = requestAnimationFrame(tick);
    };
    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        pausedAt = performance.now();
      } else {
        if (pausedAt) start += performance.now() - pausedAt;
        pausedAt = 0;
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [id, still]);
  return <canvas ref={ref} className={`figure-canvas${className ? ` ${className}` : ''}`} style={{ width: W, height: H, ...style }} aria-hidden="true" />;
}

/** Where the canvas sits relative to the now-point: its (CX, LINE) on the point. */
export const FIGURE_OFFSET = { left: -CX, top: -LINE, width: W, height: H };
