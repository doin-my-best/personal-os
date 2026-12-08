/*
 * The connection map's engine: a small force layout and a canvas renderer, no libraries.
 *
 * Layout: every dot pushes the others away (charge), every connection pulls its two ends together (a spring),
 * dots never overlap (collide), and a gentle pull keeps the whole thing near the middle. Charge is worked out on a
 * coarse grid, exactly for nearby dots and as one lump per far cell, so a couple of thousand dots stay smooth. The
 * layout cools down and stops when it settles, so an idle map costs nothing.
 *
 * Drawing: dots and labels are drawn in screen space, so they stay crisp at any zoom. Labels only show for the
 * selected dot and its neighbors, which are fanned out in a ring around it so their labels have room; each label
 * tries below, above, right, then left of its dot and takes the first spot that doesn't overlap.
 */

export type MapKind = 'note' | 'daily' | 'person' | 'task' | 'event';
export type MapNodeIn = { id: string; type: MapKind; label: string; area: string | null; done?: boolean; date?: string | null };
export type MapLinkIn = { source: string; target: string };

type Node = MapNodeIn & { x: number; y: number; vx: number; vy: number; fx: number | null; fy: number | null; deg: number; r: number };
type Link = { a: Node; b: Node };

export type MapColors = { text: string; muted: string; line: string; surface: string; area: (id: string | null) => string };

const ALPHA_MIN = 0.004;
const ALPHA_DECAY = 1 - Math.pow(ALPHA_MIN, 1 / 280);
const VELOCITY_KEEP = 0.58;
const CHARGE = -55;
const CHARGE_MAX = 320;
const CELL = 64;
const LABEL_MAX = 22;

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function radius(n: { type: MapKind; deg: number }) {
  if (n.type === 'daily') return 4;
  const base = n.type === 'note' ? 6 : 4.6;
  return base + Math.min(6, n.deg * 0.8);
}

const clip = (s: string) => (s.length > LABEL_MAX ? `${s.slice(0, LABEL_MAX - 1).trimEnd()}…` : s);

type Rect = { x: number; y: number; w: number; h: number };
const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

export type EngineOptions = {
  /** Tapped a dot (or empty space, null). */
  onTap: (id: string | null) => void;
  /** Small maps: no panning or zooming, labels on every dot. */
  compact?: boolean;
};

export class MapEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private opts: EngineOptions;
  private nodes: Node[] = [];
  private links: Link[] = [];
  private byId = new Map<string, Node>();
  private colors: MapColors;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private scale = 1;
  private tx = 0;
  private ty = 0;
  private alpha = 1;
  private alphaTarget = 0;
  private raf = 0;
  private running = false;
  private selected: Node | null = null;
  /** A small map's own note: pinned in the middle, its label in bold. */
  private focusNode: Node | null = null;
  private neighbors = new Set<Node>();
  /** Where the neighbors of the selected dot are headed, while their ring forms. */
  private ring = new Map<Node, { x: number; y: number }>();
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: null | {
    mode: 'node' | 'pan' | 'pinch';
    node?: Node;
    startX: number;
    startY: number;
    startT: number;
    moved: boolean;
    d0?: number;
    s0?: number;
    wx?: number;
    wy?: number;
  } = null;
  private fitted = false;
  /** Panned, zoomed, or dragged: after that, the view is theirs and isn't refit on its own. */
  private touched = false;
  private destroyed = false;
  private onVisibility = () => (document.hidden ? this.stop() : this.kick());

  constructor(canvas: HTMLCanvasElement, colors: MapColors, opts: EngineOptions) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.colors = colors;
    this.opts = opts;
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.cancel);
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  destroy() {
    this.destroyed = true;
    this.stop();
    this.canvas.removeEventListener('pointerdown', this.down);
    this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerup', this.up);
    this.canvas.removeEventListener('pointercancel', this.cancel);
    this.canvas.removeEventListener('wheel', this.wheel);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  setColors(c: MapColors) {
    this.colors = c;
    this.draw();
  }

  resize(w: number, h: number) {
    const dpr = window.devicePixelRatio || 1;
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    const first = !this.w;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (first || !this.fitted) this.fit();
    this.draw();
  }

  /** New data. Dots that were already on the map keep their places, so filtering doesn't scramble the layout. */
  setData(nodesIn: MapNodeIn[], linksIn: MapLinkIn[], focus?: string) {
    const old = this.byId;
    const deg = new Map<string, number>();
    for (const l of linksIn) {
      deg.set(l.source, (deg.get(l.source) ?? 0) + 1);
      deg.set(l.target, (deg.get(l.target) ?? 0) + 1);
    }
    const n = nodesIn.length;
    this.nodes = nodesIn.map((d, i) => {
      const prev = old.get(d.id);
      // New dots start on a loose spiral, which settles faster than random.
      const a = i * 2.39996;
      const rr = 12 * Math.sqrt(i + 0.5) + Math.sqrt(n) * 2;
      const node: Node = {
        ...d,
        x: prev?.x ?? Math.cos(a) * rr,
        y: prev?.y ?? Math.sin(a) * rr,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        deg: deg.get(d.id) ?? 0,
        r: 0,
      };
      node.r = radius(node);
      return node;
    });
    this.byId = new Map(this.nodes.map((x) => [x.id, x]));
    this.links = linksIn.flatMap((l) => {
      const a = this.byId.get(l.source);
      const b = this.byId.get(l.target);
      return a && b ? [{ a, b }] : [];
    });
    const keepSel = this.selected ? this.byId.get(this.selected.id) : undefined;
    this.selected = null;
    this.neighbors.clear();
    this.ring.clear();
    this.focusNode = focus ? (this.byId.get(focus) ?? null) : null;
    if (this.focusNode) {
      const f = this.focusNode;
      f.fx = f.x = 0;
      f.fy = f.y = 0;
    }
    // Settle most of the way before the first paint, so the map doesn't open in a tangle.
    const fresh = this.nodes.filter((x) => !old.has(x.id)).length;
    if (fresh) {
      this.alpha = 1;
      const steps = reducedMotion() ? 300 : Math.max(40, Math.min(220, Math.round(60000 / Math.max(1, this.nodes.length))));
      for (let i = 0; i < steps && this.alpha > ALPHA_MIN; i++) this.tick();
      this.fitted = false;
      if (this.w) this.fit();
    } else this.alpha = Math.max(this.alpha, 0.3);
    if (keepSel) this.select(keepSel.id, false);
    else this.kick();
  }

  /** Select a dot (or nothing): its neighbors fan out around it in a ring. */
  select(id: string | null, center = false) {
    for (const n of [this.selected, ...this.neighbors]) {
      if (n && n !== this.focusNode) {
        n.fx = null;
        n.fy = null;
      }
    }
    this.ring.clear();
    this.neighbors.clear();
    this.selected = id ? (this.byId.get(id) ?? null) : null;
    const s = this.selected;
    if (s) {
      for (const l of this.links) {
        if (l.a === s) this.neighbors.add(l.b);
        else if (l.b === s) this.neighbors.add(l.a);
      }
      s.fx = s.x;
      s.fy = s.y;
      const list = [...this.neighbors].sort((p, q) => Math.atan2(p.y - s.y, p.x - s.x) - Math.atan2(q.y - s.y, q.x - s.x));
      const k = list.length;
      const R = Math.max(70, (k * 34) / (2 * Math.PI)) / Math.max(0.6, Math.min(1.6, this.scale));
      const start = k ? Math.atan2(list[0].y - s.y, list[0].x - s.x) : 0;
      list.forEach((n, i) => {
        const a = start + (i / Math.max(1, k)) * Math.PI * 2;
        const to = { x: s.x + Math.cos(a) * R, y: s.y + Math.sin(a) * R };
        if (reducedMotion()) {
          n.x = to.x;
          n.y = to.y;
        }
        n.fx = n.x;
        n.fy = n.y;
        this.ring.set(n, to);
      });
      if (center) {
        this.tx = this.w / 2 - s.x * this.scale;
        this.ty = this.h / 2 - s.y * this.scale;
      }
    }
    this.alpha = Math.max(this.alpha, 0.25);
    this.kick();
  }

  /** Fit everything on screen. */
  fit() {
    if (!this.w || !this.nodes.length) {
      this.scale = 1;
      this.tx = this.w / 2;
      this.ty = this.h / 2;
      return;
    }
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of this.nodes) {
      x0 = Math.min(x0, n.x - n.r);
      y0 = Math.min(y0, n.y - n.r);
      x1 = Math.max(x1, n.x + n.r);
      y1 = Math.max(y1, n.y + n.r);
    }
    const pad = this.opts.compact ? 40 : 36;
    const s = Math.min((this.w - pad * 2) / Math.max(1, x1 - x0), (this.h - pad * 2) / Math.max(1, y1 - y0));
    this.scale = Math.max(0.2, Math.min(this.opts.compact ? 1.4 : 2, s));
    this.tx = this.w / 2 - ((x0 + x1) / 2) * this.scale;
    this.ty = this.h / 2 - ((y0 + y1) / 2) * this.scale;
    this.fitted = true;
    this.draw();
  }

  recenter() {
    this.touched = false;
    this.fit();
  }

  // ---------- Simulation ----------

  private tick() {
    const nodes = this.nodes;
    const alpha = this.alpha;
    // Charge on a grid: exact for the 3×3 cells around a dot, one lump per farther cell.
    const grid = new Map<string, { nodes: Node[]; x: number; y: number }>();
    for (const n of nodes) {
      const key = `${Math.floor(n.x / CELL)},${Math.floor(n.y / CELL)}`;
      let c = grid.get(key);
      if (!c) grid.set(key, (c = { nodes: [], x: 0, y: 0 }));
      c.nodes.push(n);
      c.x += n.x;
      c.y += n.y;
    }
    const cells = [...grid.entries()].map(([k, c]) => {
      const [gx, gy] = k.split(',').map(Number);
      return { gx, gy, nodes: c.nodes, x: c.x / c.nodes.length, y: c.y / c.nodes.length };
    });
    const reach = Math.ceil(CHARGE_MAX / CELL);
    for (const cell of cells) {
      for (const other of cells) {
        const dgx = Math.abs(other.gx - cell.gx);
        const dgy = Math.abs(other.gy - cell.gy);
        if (dgx > reach || dgy > reach) continue;
        const near = dgx <= 1 && dgy <= 1;
        for (const n of cell.nodes) {
          if (near) {
            for (const m of other.nodes) {
              if (m === n) continue;
              let dx = m.x - n.x;
              let dy = m.y - n.y;
              let d2 = dx * dx + dy * dy;
              if (d2 < 1) {
                dx = (Math.random() - 0.5) * 2;
                dy = (Math.random() - 0.5) * 2;
                d2 = dx * dx + dy * dy + 1;
              }
              const f = (CHARGE * alpha) / d2;
              n.vx += dx * f;
              n.vy += dy * f;
              // Collide: never overlap.
              const min = n.r + m.r + 5;
              if (d2 < min * min) {
                const d = Math.sqrt(d2);
                const push = ((min - d) / d) * 0.5;
                n.vx -= dx * push * 0.5;
                n.vy -= dy * push * 0.5;
              }
            }
          } else {
            const dx = other.x - n.x;
            const dy = other.y - n.y;
            const d2 = Math.max(1, dx * dx + dy * dy);
            if (d2 > CHARGE_MAX * CHARGE_MAX) continue;
            const f = (CHARGE * alpha * other.nodes.length) / d2;
            n.vx += dx * f;
            n.vy += dy * f;
          }
        }
      }
    }
    // Springs.
    for (const l of this.links) {
      const daily = l.a.type === 'daily' || l.b.type === 'daily';
      const want = (daily ? 52 : 38) + l.a.r + l.b.r;
      const dx = l.b.x + l.b.vx - (l.a.x + l.a.vx);
      const dy = l.b.y + l.b.vy - (l.a.y + l.a.vy);
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const k = (0.32 / Math.max(1, Math.min(l.a.deg, l.b.deg))) * alpha;
      const f = ((d - want) / d) * k;
      const bias = l.a.deg / (l.a.deg + l.b.deg || 1);
      l.b.vx -= dx * f * bias;
      l.b.vy -= dy * f * bias;
      l.a.vx += dx * f * (1 - bias);
      l.a.vy += dy * f * (1 - bias);
    }
    // A gentle pull toward the middle keeps separate clusters close.
    for (const n of nodes) {
      n.vx -= n.x * 0.012 * alpha;
      n.vy -= n.y * 0.016 * alpha;
    }
    for (const n of nodes) {
      if (n.fx !== null && n.fy !== null) {
        n.x = n.fx;
        n.y = n.fy;
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx *= VELOCITY_KEEP;
      n.vy *= VELOCITY_KEEP;
      n.x += n.vx;
      n.y += n.vy;
    }
    this.alpha += (this.alphaTarget - this.alpha) * ALPHA_DECAY;
  }

  /** Neighbors glide toward their places in the ring. Returns true while any are still moving. */
  private stepRing() {
    let moving = false;
    for (const [n, to] of this.ring) {
      const dx = to.x - (n.fx ?? n.x);
      const dy = to.y - (n.fy ?? n.y);
      if (Math.abs(dx) + Math.abs(dy) < 0.3) {
        n.fx = to.x;
        n.fy = to.y;
        continue;
      }
      moving = true;
      n.fx = (n.fx ?? n.x) + dx * 0.2;
      n.fy = (n.fy ?? n.y) + dy * 0.2;
    }
    return moving;
  }

  kick() {
    if (this.destroyed || this.running || (typeof document !== 'undefined' && document.hidden)) {
      if (!this.running) this.draw();
      return;
    }
    this.running = true;
    const loop = () => {
      if (this.destroyed) return;
      const ring = this.stepRing();
      const hot = this.alpha > ALPHA_MIN || this.alphaTarget > 0;
      if (hot) this.tick();
      this.draw();
      if (hot || ring || this.gesture) this.raf = requestAnimationFrame(loop);
      else {
        this.running = false;
        // Settled: frame everything, unless the view is already the person's own.
        if (!this.touched && !this.selected) this.fit();
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  private stop() {
    cancelAnimationFrame(this.raf);
    this.running = false;
  }

  // ---------- Drawing ----------

  private sx = (x: number) => x * this.scale + this.tx;
  private sy = (y: number) => y * this.scale + this.ty;
  private dotR = (n: Node) => n.r * Math.max(0.55, Math.min(1.6, Math.sqrt(this.scale)));

  private shape(n: Node, x: number, y: number, r: number) {
    const c = this.ctx;
    c.beginPath();
    if (n.type === 'task') c.roundRect(x - r, y - r, r * 2, r * 2, r * 0.45);
    else if (n.type === 'event') {
      const k = r * 1.25;
      c.moveTo(x, y - k);
      c.lineTo(x + k, y);
      c.lineTo(x, y + k);
      c.lineTo(x - k, y);
      c.closePath();
    } else c.arc(x, y, r, 0, Math.PI * 2);
  }

  draw() {
    if (!this.w) return;
    const c = this.ctx;
    const col = this.colors;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    const sel = this.selected;
    const lit = (n: Node) => !sel || n === sel || this.neighbors.has(n);

    // Lines.
    c.lineCap = 'round';
    for (const l of this.links) {
      const hi = sel && (l.a === sel || l.b === sel);
      c.globalAlpha = sel ? (hi ? 0.9 : 0.08) : 0.45;
      c.strokeStyle = hi ? col.area(sel!.area) : col.muted;
      c.lineWidth = hi ? 1.6 : 1;
      c.beginPath();
      c.moveTo(this.sx(l.a.x), this.sy(l.a.y));
      c.lineTo(this.sx(l.b.x), this.sy(l.b.y));
      c.stroke();
    }

    // Dots: the lit ones last, so they sit on top.
    const order = sel ? [...this.nodes.filter((n) => !lit(n)), ...this.nodes.filter((n) => lit(n) && n !== sel), sel] : this.nodes;
    for (const n of order) {
      const x = this.sx(n.x);
      const y = this.sy(n.y);
      const r = this.dotR(n);
      if (x < -20 || y < -20 || x > this.w + 20 || y > this.h + 20) continue;
      let a = lit(n) ? 1 : 0.16;
      if (n.type === 'daily') a *= 0.6;
      if (n.done) a *= 0.5;
      c.globalAlpha = a;
      const color = col.area(n.area);
      this.shape(n, x, y, r);
      if (n.type === 'person') {
        c.fillStyle = col.surface;
        c.fill();
        c.lineWidth = 2.2;
        c.strokeStyle = color;
        c.stroke();
      } else {
        c.fillStyle = color;
        c.fill();
      }
      if (n === sel) {
        c.globalAlpha = 1;
        c.lineWidth = 2;
        c.strokeStyle = col.text;
        this.shape(n, x, y, r + 3.5);
        c.stroke();
      }
    }
    c.globalAlpha = 1;

    // Labels: the selected dot and its neighbors (on a small map, every dot).
    const labeled = this.opts.compact ? this.nodes : sel ? [sel, ...this.neighbors] : [];
    if (labeled.length) this.drawLabels(labeled);
  }

  private drawLabels(list: Node[]) {
    const c = this.ctx;
    const col = this.colors;
    const placed: Rect[] = [];
    const fontSize = 12;
    const padX = 7;
    const h = fontSize + 8;
    // Keep labels off every lit dot.
    const dots: Rect[] = list.map((n) => {
      const r = this.dotR(n) + 2;
      return { x: this.sx(n.x) - r, y: this.sy(n.y) - r, w: r * 2, h: r * 2 };
    });
    const first = this.selected ?? this.focusNode;
    const ordered = first ? [first, ...list.filter((n) => n !== first)] : list;
    const family = getComputedStyle(this.canvas).fontFamily || 'system-ui, sans-serif';
    for (const n of ordered) {
      const bold = n === this.selected || n === this.focusNode;
      c.font = `${bold ? 600 : 400} ${fontSize}px ${family}`;
      const text = clip(n.label);
      const w = c.measureText(text).width + padX * 2;
      const x = this.sx(n.x);
      const y = this.sy(n.y);
      const r = this.dotR(n) + 5;
      const tries: Rect[] = [
        { x: x - w / 2, y: y + r, w, h },
        { x: x - w / 2, y: y - r - h, w, h },
        { x: x + r, y: y - h / 2, w, h },
        { x: x - r - w, y: y - h / 2, w, h },
        { x: x - w / 2, y: y + r + h + 2, w, h },
        { x: x - w / 2, y: y - r - h * 2 - 2, w, h },
      ];
      let best = tries[0];
      let bestHit = Infinity;
      for (const t of tries) {
        // Stay inside the map.
        const inside = t.x >= 2 && t.y >= 2 && t.x + t.w <= this.w - 2 && t.y + t.h <= this.h - 2;
        const hit = placed.reduce((s, p) => s + overlap(t, p), 0) + dots.reduce((s, d) => s + overlap(t, d), 0) + (inside ? 0 : 10000);
        if (hit < bestHit) {
          best = t;
          bestHit = hit;
          if (hit === 0) break;
        }
      }
      placed.push(best);
      c.globalAlpha = 0.96;
      c.fillStyle = col.surface;
      c.strokeStyle = col.line;
      c.lineWidth = 1;
      c.beginPath();
      c.roundRect(best.x, best.y, best.w, best.h, h / 2);
      c.fill();
      c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = col.text;
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      c.fillText(text, best.x + padX, best.y + best.h / 2 + 0.5);
    }
  }

  // ---------- Pointers ----------

  private local(e: PointerEvent | WheelEvent) {
    const b = this.canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  private hit(px: number, py: number) {
    let best: Node | null = null;
    let bd = Infinity;
    for (const n of this.nodes) {
      const d = Math.hypot(this.sx(n.x) - px, this.sy(n.y) - py);
      const reach = this.dotR(n) + 12;
      if (d < reach && d < bd) {
        best = n;
        bd = d;
      }
    }
    return best;
  }

  private down = (e: PointerEvent) => {
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    this.canvas.setPointerCapture(e.pointerId);
    if (this.pointers.size === 2 && !this.opts.compact) {
      // Two fingers: pinch to zoom, and pan with the middle.
      if (this.gesture?.mode === 'node' && this.gesture.node && !this.pinned(this.gesture.node)) {
        this.gesture.node.fx = null;
        this.gesture.node.fy = null;
      }
      const [a, b] = [...this.pointers.values()];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      this.gesture = {
        mode: 'pinch',
        startX: mx,
        startY: my,
        startT: performance.now(),
        moved: true,
        d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        s0: this.scale,
        wx: (mx - this.tx) / this.scale,
        wy: (my - this.ty) / this.scale,
      };
      return;
    }
    if (this.pointers.size > 1) return;
    const n = this.hit(p.x, p.y);
    this.gesture = { mode: n ? 'node' : 'pan', node: n ?? undefined, startX: p.x, startY: p.y, startT: performance.now(), moved: false };
  };

  private pinned(n: Node) {
    return n === this.selected || this.neighbors.has(n) || n === this.focusNode;
  }

  private move = (e: PointerEvent) => {
    const g = this.gesture;
    if (!this.pointers.has(e.pointerId)) {
      // Hovering with a mouse: a pointer cursor over dots.
      if (e.pointerType === 'mouse') {
        const p = this.local(e);
        this.canvas.style.cursor = this.hit(p.x, p.y) ? 'pointer' : this.opts.compact ? 'default' : 'grab';
      }
      return;
    }
    const p = this.local(e);
    const last = this.pointers.get(e.pointerId)!;
    this.pointers.set(e.pointerId, p);
    if (!g) return;
    if (g.mode === 'pinch') {
      const [a, b] = [...this.pointers.values()];
      if (!a || !b) return;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      this.scale = Math.max(0.2, Math.min(4, g.s0! * (d / g.d0!)));
      this.tx = mx - g.wx! * this.scale;
      this.ty = my - g.wy! * this.scale;
      this.touched = true;
      this.draw();
      return;
    }
    if (!g.moved && Math.hypot(p.x - g.startX, p.y - g.startY) > 5) {
      g.moved = true;
      this.touched = true;
      if (g.mode === 'node' && g.node) {
        this.alphaTarget = 0.25;
        this.kick();
      }
    }
    if (!g.moved) return;
    if (g.mode === 'node' && g.node) {
      g.node.fx = (p.x - this.tx) / this.scale;
      g.node.fy = (p.y - this.ty) / this.scale;
      this.ring.delete(g.node);
      if (g.node === this.selected) this.relayRing();
    } else if (g.mode === 'pan' && !this.opts.compact) {
      this.tx += p.x - last.x;
      this.ty += p.y - last.y;
      this.canvas.style.cursor = 'grabbing';
      this.draw();
    }
  };

  /** The selected dot moved: its ring follows. */
  private relayRing() {
    const s = this.selected;
    if (!s || s.fx === null || s.fy === null) return;
    const list = [...this.neighbors];
    const k = list.length;
    const R = Math.max(70, (k * 34) / (2 * Math.PI)) / Math.max(0.6, Math.min(1.6, this.scale));
    list
      .sort((p, q) => Math.atan2(p.y - s.fy!, p.x - s.fx!) - Math.atan2(q.y - s.fy!, q.x - s.fx!))
      .forEach((n, i) => {
        const a = (i / Math.max(1, k)) * Math.PI * 2;
        this.ring.set(n, { x: s.fx! + Math.cos(a) * R, y: s.fy! + Math.sin(a) * R });
      });
  }

  private up = (e: PointerEvent) => {
    const g = this.gesture;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size) {
      // One finger of a pinch lifted: carry on panning with the other.
      if (g?.mode === 'pinch') {
        const [rest] = [...this.pointers.values()];
        this.gesture = { mode: 'pan', startX: rest.x, startY: rest.y, startT: performance.now(), moved: true };
      }
      return;
    }
    this.gesture = null;
    this.canvas.style.cursor = '';
    if (!g) return;
    if (g.mode === 'node' && g.node && g.moved) {
      if (!this.pinned(g.node)) {
        g.node.fx = null;
        g.node.fy = null;
      }
      this.alphaTarget = 0;
      this.alpha = Math.max(this.alpha, 0.2);
      this.kick();
      return;
    }
    if (!g.moved && performance.now() - g.startT < 600 && g.mode !== 'pinch') {
      this.opts.onTap(g.node ? g.node.id : null);
    }
  };

  private cancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (g?.mode === 'node' && g.node && !this.pinned(g.node)) {
      g.node.fx = null;
      g.node.fy = null;
    }
    this.alphaTarget = 0;
    if (!this.pointers.size) this.gesture = null;
    this.kick();
  };

  private wheel = (e: WheelEvent) => {
    if (this.opts.compact) return;
    e.preventDefault();
    const p = this.local(e);
    const wx = (p.x - this.tx) / this.scale;
    const wy = (p.y - this.ty) / this.scale;
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    this.scale = Math.max(0.2, Math.min(4, this.scale * k));
    this.tx = p.x - wx * this.scale;
    this.ty = p.y - wy * this.scale;
    this.touched = true;
    this.draw();
  };
}
