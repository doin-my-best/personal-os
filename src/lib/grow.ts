import { useLayoutEffect, useRef } from 'react';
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

export const stillMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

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

/** True while a hero trip is under way, so the usual screen slide stays out of its way. */
export const heroActive = () => heroKey !== null;

/**
 * Goes to a new screen with `from` growing into whatever claims `key` there (see useHeroTarget). Where the
 * browser can't, or motion is reduced, it just goes. `returnKey` marks the tile that should land back in its
 * place when you come back.
 */
export function heroNavigate(from: HTMLElement, key: string, go: () => void, returnKey?: string) {
  const start = (document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }).startViewTransition;
  if (!start || stillMotion()) return go();
  heroKey = key;
  landing = returnKey ?? null;
  from.style.setProperty('view-transition-name', 'dmb-hero');
  document.documentElement.classList.add('hero-nav');
  const t = start.call(document, () => {
    from.style.removeProperty('view-transition-name');
    flushSync(go);
  });
  const done = () => {
    heroKey = null;
    document.documentElement.classList.remove('hero-nav');
    document.querySelectorAll<HTMLElement>('[data-hero]').forEach((el) => {
      el.style.removeProperty('view-transition-name');
      delete el.dataset.hero;
    });
  };
  t.finished.then(done, done);
}

/** The element that a hero trip for `key` grows into. */
export function useHeroTarget<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (heroKey === key && ref.current) {
      ref.current.style.setProperty('view-transition-name', 'dmb-hero');
      ref.current.dataset.hero = '1';
    }
  });
  return ref;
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
