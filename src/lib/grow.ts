import { reducedMotion } from './prefs';
import { useRef } from 'react';
import { flushSync } from 'react-dom';

/**
 * "Grow into place": what you tap becomes the thing it opens.
 *
 * Two ways in:
 * - A sheet or panel on the same screen (the task drawer) grows out of the row you pressed, and shrinks back
 *   into it when it closes. That's `growFrom`.
 * - A new screen (a Hobbies square opening the Hobbies page) uses the browser's View Transitions, which hold
 *   a picture of the old screen while the square grows into the new one. That's `heroNavigate`.
 */

export const stillMotion = () => reducedMotion();

/* ---------- what was just pressed ---------- */

const GROWS_FROM = '.row, .sc, .tile-pill, .event, .event-chip, .agenda li, [data-grow]';
let lastPress: { el: HTMLElement; at: number } | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(GROWS_FROM) ?? null;
      lastPress = el ? { el, at: performance.now() } : null;
    },
    true,
  );
}

/** The row or tile pressed a moment ago, if it's still on screen. Keyboard opens have none, and get the plain slide. */
export function pressedOrigin(withinMs = 900): HTMLElement | null {
  if (!lastPress || performance.now() - lastPress.at > withinMs || !lastPress.el.isConnected) return null;
  const r = lastPress.el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return lastPress.el;
}

/* ---------- a panel growing out of a row ---------- */

const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * Grows `target` (in its final place) out of `origin`. The panel starts moved onto the row and cropped to the
 * row's size, then opens to its full self, so nothing inside is stretched. `back` plays it the other way.
 */
export function growFrom(target: HTMLElement, origin: HTMLElement, { back = false, radius = '18px 18px 0 0' } = {}) {
  const t = target.getBoundingClientRect();
  const o = origin.getBoundingClientRect();
  const dx = o.left - t.left;
  const dy = o.top - t.top;
  const right = Math.max(0, t.width - o.width);
  const bottom = Math.max(0, t.height - o.height);
  const small = { transform: `translate(${dx}px, ${dy}px)`, clipPath: `inset(0px ${right}px ${bottom}px 0px round 12px)` };
  const full = { transform: 'translate(0px, 0px)', clipPath: `inset(0px 0px 0px 0px round ${radius})` };
  return target.animate(back ? [full, small] : [small, full], {
    duration: back ? 300 : 420,
    easing: back ? 'cubic-bezier(0.4, 0, 0.2, 1)' : EASE_OUT,
    fill: back ? 'forwards' : 'none',
  });
}

/* ---------- a tile growing into a new screen ---------- */

let heroKey: string | null = null;
let landing: string | null = null;

/** True while a grow is under way, so the usual screen slide stays out of its way. */
export const heroActive = () => heroKey !== null;

/**
 * Goes to a new screen with `from` growing to fill it. A plain panel the color of the page swells out of the
 * tile (no pictures of the screen are taken, which is what made it catch on iPhone), the new screen is put in
 * place underneath it, and then the panel fades away to show it. `returnKey` marks the tile that should land
 * back in its place when you come back.
 */
export function heroNavigate(from: HTMLElement, key: string, go: () => void, returnKey?: string) {
  if (stillMotion()) return go();
  const r = from.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const radius = getComputedStyle(from).borderRadius || '14px';
  heroKey = key;
  landing = returnKey ?? null;
  const veil = document.createElement('div');
  veil.className = 'grow-veil';
  document.body.appendChild(veil);
  // It fills the content area: the whole screen on a phone, beside the sidebar on a wider one.
  const area = document.querySelector('main.main')?.getBoundingClientRect();
  const left = area && area.left > 0 ? area.left : 0;
  const small = `inset(${r.top}px ${vw - r.right}px ${vh - r.bottom}px ${r.left}px round ${radius})`;
  const big = `inset(0px 0px 0px ${left}px round 0px)`;
  // One motion: it swells out of the tile and, from about halfway, melts into the new screen beneath it.
  const grow = veil.animate(
    [
      { clipPath: small, backgroundColor: 'var(--surface)', opacity: 1, offset: 0 },
      { opacity: 1, offset: 0.45 },
      { clipPath: big, backgroundColor: 'var(--bg)', opacity: 0, offset: 1 },
    ],
    { duration: 380, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)', fill: 'forwards' },
  );
  // The new screen goes in underneath right away, so it's there as the panel opens out.
  requestAnimationFrame(() => flushSync(go));
  const finish = () => {
    heroKey = null;
    veil.remove();
  };
  grow.finished.then(finish, finish);
}

/* ---------- a little map zooming into the screen it maps ---------- */

let zoom: { key: string; rects: DOMRect[]; colors: string[]; at: number } | null = null;

/**
 * Goes to a new screen whose tiles zoom out of a small map of them (a Settings group's little grid of
 * rectangles). Remembers where each little rectangle sits, then `zoomInto` on the new screen grows each tile
 * out of its own rectangle.
 */
export function zoomNavigate(key: string, minis: HTMLElement[], go: () => void, returnKey?: string) {
  if (stillMotion() || !minis.length) return go();
  zoom = { key, rects: minis.map((m) => m.getBoundingClientRect()), colors: minis.map((m) => getComputedStyle(m).backgroundColor), at: performance.now() };
  heroKey = 'zoom';
  landing = returnKey ?? null;
  flushSync(go);
  // Should the new screen never pick it up, the usual slides come back on their own.
  window.setTimeout(() => {
    if (heroKey === 'zoom') heroKey = null;
  }, 1500);
}

/** Hides the tiles until they're measured, so nothing flashes in its final spot first. */
export function zoomPending(key: string) {
  return !!zoom && zoom.key === key && performance.now() - zoom.at < 1500;
}

/** On the new screen: each tile grows out of its little rectangle, one just after another. */
export function zoomInto(key: string, tiles: HTMLElement[]) {
  const z = zoom;
  zoom = null;
  const done = () => {
    if (heroKey === 'zoom') heroKey = null;
  };
  for (const t of tiles) t.style.opacity = '';
  if (!z || z.key !== key || performance.now() - z.at > 1500) return done();
  let last: Animation | null = null;
  // The map's first rectangle sets the order: tiles spread out from where you tapped, row by row.
  const first = tiles[0]?.getBoundingClientRect();
  tiles.forEach((t, i) => {
    const from = z.rects[i];
    if (!from) return;
    const to = t.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const row = first ? Math.round((to.top - first.top) / Math.max(1, to.height)) : 0;
    const col = first ? Math.round((to.left - first.left) / Math.max(1, to.width)) : i;
    const timing = { duration: 560, delay: (row + col) * 34, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' as const };
    // Only transform and opacity move, so the browser's compositor does all the work and it stays smooth.
    t.style.willChange = 'transform';
    last = t.animate(
      [
        {
          transformOrigin: '0 0',
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
        },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      timing,
    );
    last.finished.then(
      () => (t.style.willChange = ''),
      () => (t.style.willChange = ''),
    );
    // The map's color rides on top as a layer that fades away, so the rectangle turns into the tile without
    // repainting the tile itself on every frame.
    if (z.colors[i]) {
      const tint = document.createElement('span');
      tint.className = 'zoom-tint';
      tint.style.background = z.colors[i];
      t.appendChild(tint);
      const fade = tint.animate([{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { ...timing, fill: 'both' });
      fade.finished.then(
        () => tint.remove(),
        () => tint.remove(),
      );
    }
    // What's inside the tile comes in once it's big enough to read, so nothing looks squashed on the way.
    for (const child of t.children)
      if (!(child as HTMLElement).classList.contains('zoom-tint'))
        (child as HTMLElement).animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], timing);
  });
  if (last) (last as Animation).finished.then(done, done);
  else done();
}

/* ---------- and back again: the tiles shrinking into the little map ---------- */

let shrink: { key: string; layer: HTMLElement; ghosts: HTMLElement[]; at: number } | null = null;

const clearShrink = () => {
  shrink?.layer.remove();
  shrink = null;
  if (heroKey === 'zoom') heroKey = null;
};

/**
 * Leaving a group page for Settings: copies of its tiles stay on top, right where they were, while Settings
 * comes in underneath. `zoomOutInto` then shrinks each copy back into its little rectangle on the group's tile.
 * Call it just before the screen changes.
 */
export function zoomOutFrom(key: string, tiles: HTMLElement[]) {
  if (stillMotion() || !tiles.length) return;
  clearShrink();
  const page = tiles[0].closest<HTMLElement>('.settings-tier');
  const layer = document.createElement('div');
  layer.className = 'zoom-ghosts';
  if (page) layer.style.setProperty('--group', getComputedStyle(page).getPropertyValue('--group'));
  const ghosts = tiles.map((t) => {
    const r = t.getBoundingClientRect();
    const g = t.cloneNode(true) as HTMLElement;
    g.querySelectorAll('.zoom-tint').forEach((x) => x.remove());
    g.removeAttribute('href');
    g.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;opacity:1`;
    layer.appendChild(g);
    return g;
  });
  // A sheet the color of the page sits behind the copies, so Settings isn't showing yet while they start to move.
  const area = document.querySelector('main.main')?.getBoundingClientRect();
  const sheet = document.createElement('div');
  sheet.className = 'zoom-sheet';
  if (area) sheet.style.cssText = `left:${Math.max(0, area.left)}px;top:0;right:0;bottom:0`;
  layer.prepend(sheet);
  document.body.appendChild(layer);
  shrink = { key, layer, ghosts, at: performance.now() };
  heroKey = 'zoom';
  landing = null;
  // Should Settings never pick them up, the copies go and the usual slides come back.
  window.setTimeout(() => {
    if (shrink && performance.now() - shrink.at >= 1400) clearShrink();
  }, 1500);
}

export function zoomOutPending(key: string) {
  return !!shrink && shrink.key === key && performance.now() - shrink.at < 1400;
}

/** On Settings: each copied tile shrinks into its little rectangle, taking on the map's color as it lands. */
export function zoomOutInto(key: string, minis: HTMLElement[], around: HTMLElement[] = []) {
  const z = shrink;
  if (!z || z.key !== key) return clearShrink();
  // Settings comes up through the sheet as the tiles fold away, and its other tiles settle in, a touch small
  // at first, so the whole screen arrives together rather than sitting there underneath.
  const sheet = z.layer.querySelector<HTMLElement>('.zoom-sheet');
  sheet?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 520, easing: 'ease-out', fill: 'forwards' });
  around.forEach((t, i) =>
    t.animate(
      [
        { transform: 'scale(0.94)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 420, delay: 120 + i * 25, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
    ),
  );
  const first = z.ghosts[0]?.getBoundingClientRect();
  const steps = z.ghosts.map((g) => {
    const r = g.getBoundingClientRect();
    return first ? Math.round((r.top - first.top) / Math.max(1, r.height)) + Math.round((r.left - first.left) / Math.max(1, r.width)) : 0;
  });
  const most = Math.max(0, ...steps);
  let last: Animation | null = null;
  z.ghosts.forEach((g, i) => {
    const to = minis[i]?.getBoundingClientRect();
    if (!to) {
      g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
      return;
    }
    const from = g.getBoundingClientRect();
    // The far tiles go first, so it all folds back toward the tile you came from.
    const timing = { duration: 460, delay: (most - steps[i]) * 30, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'forwards' as const };
    g.style.willChange = 'transform';
    last = g.animate(
      [
        { transformOrigin: '0 0', transform: 'none' },
        {
          transformOrigin: '0 0',
          transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`,
        },
      ],
      timing,
    );
    for (const child of g.children) (child as HTMLElement).animate([{ opacity: 1 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }], timing);
    const tint = document.createElement('span');
    tint.className = 'zoom-tint';
    tint.style.background = getComputedStyle(minis[i]).backgroundColor;
    g.appendChild(tint);
    tint.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { ...timing, fill: 'both' });
  });
  if (last) (last as Animation).finished.then(clearShrink, clearShrink);
  else clearShrink();
}

/* ---------- a settings tile opening into its page, and the page folding back into the tile ---------- */

const contentArea = () => {
  const m = document.querySelector('main.main')?.getBoundingClientRect();
  const left = m && m.left > 0 ? m.left : 0;
  return { left, top: 0, width: window.innerWidth - left, height: window.innerHeight };
};
const scaleTo = (from: DOMRect | { left: number; top: number; width: number; height: number }, to: typeof from) =>
  `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`;

/** The new page's parts rise in one after another, as if they came out of the tile. */
function riseIn(root: ParentNode, delay = 140) {
  const parts = [...root.querySelectorAll<HTMLElement>('main .page > *')].slice(0, 10);
  parts.forEach((el, i) =>
    el.animate(
      [
        { opacity: 0, transform: 'translateY(14px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 380, delay: delay + i * 45, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
    ),
  );
}

/**
 * Opens a settings page from its tile: a copy of the tile swells to fill the screen and melts away as the page's
 * parts rise in underneath. Only transform and opacity move, so it stays smooth.
 */
export function tileOpen(tile: HTMLElement, go: () => void) {
  if (stillMotion()) return go();
  const r = tile.getBoundingClientRect();
  const area = contentArea();
  const page = tile.closest<HTMLElement>('.settings-tier');
  const ghost = tile.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('href');
  ghost.classList.add('tile-ghost');
  ghost.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:60;pointer-events:none`;
  if (page) ghost.style.setProperty('--group', getComputedStyle(page).getPropertyValue('--group'));
  document.body.appendChild(ghost);
  heroKey = 'zoom';
  landing = null;
  const timing = { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' as const };
  // Corners and edge ease off as it grows, so they don't stretch with it.
  const radius = getComputedStyle(tile).borderTopLeftRadius || '14px';
  ghost.animate(
    [
      { transformOrigin: '0 0', transform: 'none', borderRadius: radius, borderColor: getComputedStyle(tile).borderTopColor },
      { borderColor: 'transparent', offset: 0.3 },
      { transformOrigin: '0 0', transform: scaleTo(r, area), borderRadius: '0px', borderColor: 'transparent' },
    ],
    timing,
  );
  for (const child of ghost.children) (child as HTMLElement).animate([{ opacity: 1 }, { opacity: 0, offset: 0.25 }, { opacity: 0 }], timing);
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 460, easing: 'ease-out', fill: 'forwards' });
  requestAnimationFrame(() => {
    flushSync(go);
    riseIn(document, 120);
  });
  const done = () => {
    ghost.remove();
    if (heroKey === 'zoom') heroKey = null;
  };
  fade.finished.then(done, done);
}

let folding: { to: string; layer: HTMLElement; panel: HTMLElement; at: number } | null = null;
const clearFold = () => {
  folding?.layer.remove();
  folding = null;
  if (heroKey === 'zoom') heroKey = null;
};

/**
 * Leaving a settings page for its group: a copy of the page stays on top while the group comes in underneath.
 * `foldInto` then shrinks it into the tile it came from. `self` is this page's address, to find that tile.
 */
export function foldFrom(self: string) {
  if (stillMotion()) return;
  clearFold();
  const area = contentArea();
  const pageEl = document.querySelector<HTMLElement>('main .page');
  const layer = document.createElement('div');
  layer.className = 'zoom-ghosts';
  const sheet = document.createElement('div');
  sheet.className = 'zoom-sheet';
  sheet.style.cssText = `left:${area.left}px;top:0;right:0;bottom:0`;
  const panel = document.createElement('div');
  panel.className = 'fold-panel';
  panel.style.cssText = `left:${area.left}px;top:0;width:${area.width}px;height:${area.height}px`;
  if (pageEl) {
    const copy = pageEl.cloneNode(true) as HTMLElement;
    const pr = pageEl.getBoundingClientRect();
    copy.style.cssText = `position:absolute;left:${pr.left - area.left}px;top:${pr.top}px;width:${pr.width}px;margin:0`;
    copy.classList.add('fold-copy');
    panel.appendChild(copy);
  }
  layer.append(sheet, panel);
  document.body.appendChild(layer);
  folding = { to: self, layer, panel, at: performance.now() };
  heroKey = 'zoom';
  landing = null;
  window.setTimeout(() => {
    if (folding && performance.now() - folding.at >= 1400) clearFold();
  }, 1500);
}

/** On the group page: which tile the page should fold into, if one is on its way. */
export function foldPending() {
  return folding && performance.now() - folding.at < 1400 ? folding.to : null;
}

export function foldInto(tile: HTMLElement | null, around: HTMLElement[] = []) {
  const f = folding;
  if (!f || !tile) return clearFold();
  const to = tile.getBoundingClientRect();
  const area = contentArea();
  const radius = parseFloat(getComputedStyle(tile).borderTopLeftRadius) || 14;
  const sx = to.width / area.width;
  const sy = to.height / area.height;
  const timing = { duration: 480, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'forwards' as const };
  // The real tile comes up under the copy for the last stretch, so it lands crisp, edge and all.
  tile.style.opacity = '';
  tile.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { ...timing, fill: 'both' });
  f.panel.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 480, easing: 'linear', fill: 'forwards' });
  // The copy's color turns from the page's to the tile's as it lands, and its corners round off to the tile's.
  f.panel.style.setProperty('--tile-bg', getComputedStyle(tile).backgroundColor);
  const last = f.panel.animate(
    [
      { transformOrigin: '0 0', transform: 'none', borderRadius: '0px' },
      { transformOrigin: '0 0', transform: scaleTo(area, to), borderRadius: `${radius / sx}px / ${radius / sy}px` },
    ],
    timing,
  );
  f.panel.querySelector('.fold-copy')?.animate([{ opacity: 1 }, { opacity: 0, offset: 0.35 }, { opacity: 0 }], timing);
  const tint = document.createElement('span');
  tint.className = 'zoom-tint';
  tint.style.background = 'var(--tile-bg)';
  f.panel.appendChild(tint);
  tint.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.8 }, { opacity: 1 }], { ...timing, fill: 'both' });
  f.layer.querySelector('.zoom-sheet')?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 480, easing: 'ease-out', fill: 'forwards' });
  around.forEach((t, i) =>
    t.animate(
      [
        { transform: 'scale(0.94)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 420, delay: 100 + i * 25, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
    ),
  );
  const done = () => clearFold();
  last.finished.then(done, done);
}

/**
 * The browser's back button. This listener goes in before the router's own, so a screen can still see itself as
 * it leaves. `whenPopped` sets what runs; it hands back a way to stop.
 */
let popped: (() => void) | null = null;
if (typeof window !== 'undefined') window.addEventListener('popstate', () => popped?.());
export function whenPopped(fn: () => void) {
  popped = fn;
  return () => {
    if (popped === fn) popped = null;
  };
}

/** Kept so screens can still mark what they are; the grow no longer needs it. */
export function useHeroTarget<T extends HTMLElement>(_key: string) {
  return useRef<T>(null);
}

/* ---------- every link that opens another screen ---------- */

/** What grows when tapped: rows, squares, and pills that open another screen. */
const GROW_LINKS = 'a.row, a.view-row, a.sc, a.tile-pill, a.widget-row, a.note-row, a.kit-who, a[data-grow]';
/** Where it doesn't: Settings (it gets its own sliding navigation), anything inside a sheet, and opt-outs. */
const NO_GROW = '.settings-list, .settings-page, .overlay, .drawer, [data-no-grow]';

/** How a tapped link is found again when you come back: its own id if it has one, or where it went. */
const growId = (a: HTMLElement) => a.dataset.growId ?? a.getAttribute('href') ?? '';

/**
 * Turns taps on those links into a grow: the link swells into the screen it opens. Call once, near the top of
 * the app. It runs before the link's own handler, so the link still does its own extra work (like remembering
 * which list you opened); it just doesn't navigate a second time.
 */
export function listenForGrowLinks(base: string, navigate: (to: string) => void) {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!a || a.target || !a.matches(GROW_LINKS) || a.closest(NO_GROW)) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin || !url.pathname.startsWith(`${base}/`)) return;
    const to = url.pathname.slice(base.length) + url.search + url.hash;
    const here = location.pathname.slice(base.length) || '/';
    if (to === here) return;
    e.preventDefault();
    heroNavigate(a, 'page', () => navigate(to), `${here}|${growId(a)}`);
  };
  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}

/**
 * Back on the screen you left from, the row or square you tapped settles into its spot. Tries for a few frames,
 * since a list can arrive a moment after the screen.
 */
export function landOn(path: string, root: ParentNode = document) {
  if (heroKey || !landing) return;
  const bar = landing.indexOf('|');
  if (landing.slice(0, bar) !== path) return;
  const id = landing.slice(bar + 1);
  landing = null;
  if (stillMotion()) return;
  let tries = 0;
  const look = () => {
    const el = [...root.querySelectorAll<HTMLElement>('a[href], [data-grow-id]')].find((x) => growId(x) === id);
    if (!el) return void (++tries < 10 && requestAnimationFrame(look));
    el.classList.add('grow-land');
    el.addEventListener('animationend', () => el.classList.remove('grow-land'), { once: true });
  };
  requestAnimationFrame(look);
}
