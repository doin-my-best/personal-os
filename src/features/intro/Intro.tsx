import { useEffect, useRef, useState } from 'react';
import { type IntroMode, useSettings } from '../../settings';
import './intro.css';

/*
 * The opening animation. The app icon's dark tile fills the screen with the same lockup as the page
 * eyebrow, just large: the day-line glyph with "Doin' My Best" beside it, readable from the first frame.
 *   1. 0 to 0.3s: line and name appear, still.
 *   2. 0.3 to 1.3s: the dot sets off slowly, speeds up, and grows white contrails while the name holds steady.
 *   3. 1.3 to 2.0s: the lockup shrinks and glides into the page's eyebrow as the dark tile clears.
 * A tap skips it, it can never outstay 3 seconds, and Settings decides how often it plays.
 */

const MODE_KEY = 'pos-intro-mode';
const DATE_KEY = 'pos-intro-date';
const SESSION_KEY = 'dmb-intro-played';
/** Ask for a replay from anywhere, e.g. Settings' "Play it now". */
export const playIntro = () => window.dispatchEvent(new Event('dmb:intro'));

let playing = false;
/** True while the opening animation is on screen, so nothing else opens over it. */
export const introPlaying = () => playing;

/** Timeline, in ms. */
const SHOW = 150; // fade in
const RUN0 = 300; // the dot sets off
const RUN1 = 1300; // and arrives; the hand-off begins
const END = 2000; // gone
const LAND = 150; // crossfade with the real eyebrow at the end
const HARD_STOP = 3000;

/*
 * The glyph, in the same 12-unit-high space as the eyebrow glyph (Brand.tsx: track 2..26, fill to 17, dot at 18),
 * but on a longer 40-unit line so the run reads. During the hand-off the line's tail retracts behind the dot, so the
 * finished mark is the eyebrow glyph exactly, sitting in units 12..40.
 */
const VW = 40;
const VY = 6;
const DOT0 = 4;
const DOT1 = 30;
const TAIL1 = 14;
const R = 3.6;

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Decided from local storage at startup, so there's no wait on the server. */
function shouldPlay() {
  try {
    const mode = (localStorage.getItem(MODE_KEY) as IntroMode | null) ?? 'daily';
    if (mode === 'off') return false;
    if (sessionStorage.getItem(SESSION_KEY)) return false;
    if (mode === 'daily') {
      const today = localDay();
      if (localStorage.getItem(DATE_KEY) === today) return false;
      localStorage.setItem(DATE_KEY, today);
    }
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    /* storage blocked: play once */
  }
  return true;
}

/** Slow start, strong acceleration, then a short settle so the dot doesn't slam to a stop. */
function run(p: number) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const k = 0.82;
  if (p < k) return 0.9 * (p / k) ** 3;
  const q = (p - k) / (1 - k);
  return 0.9 + 0.1 * (1 - (1 - q) ** 2);
}
const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

type Box = { left: number; top: number; width: number; height: number };
type Target = { word: Box; glyph: Box | null; color: string };

/** The real eyebrow brand on the current page, if there is one and it's on screen. */
function findTarget(): Target | null {
  const el = document.querySelector<HTMLElement>('.ph .brand-eyebrow');
  if (!el) return null;
  const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  if (!text) return null;
  const range = document.createRange();
  range.selectNodeContents(text);
  const w = range.getBoundingClientRect();
  if (!w.width) return null;
  const g = el.querySelector('svg')?.getBoundingClientRect();
  return {
    word: { left: w.left, top: w.top, width: w.width, height: w.height },
    glyph: g && g.width > 0 ? { left: g.left, top: g.top, width: g.width, height: g.height } : null,
    color: getComputedStyle(el).color,
  };
}

export function Intro() {
  const { data: settings } = useSettings();
  const [run_, setRun] = useState(() => (shouldPlay() ? 1 : 0));
  const root = useRef<HTMLDivElement>(null);
  const lockup = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const track = useRef<SVGLineElement>(null);
  const fill = useRef<SVGLineElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const trails = useRef<(SVGPathElement | null)[]>([]);
  const word = useRef<HTMLSpanElement>(null);
  const skip = useRef(false);

  // Remember the setting locally so the next cold start can decide instantly.
  useEffect(() => {
    if (!settings) return;
    try {
      localStorage.setItem(MODE_KEY, settings.introMode ?? 'daily');
    } catch {}
  }, [settings]);

  // Let others know when it's on screen and when it's done (the intro tour waits for it).
  useEffect(() => {
    playing = run_ > 0;
    if (!run_) window.dispatchEvent(new Event('dmb:intro-done'));
  }, [run_]);

  // "Play it now" from Settings.
  useEffect(() => {
    const again = () => setRun((n) => n + 1);
    window.addEventListener('dmb:intro', again);
    return () => window.removeEventListener('dmb:intro', again);
  }, []);

  useEffect(() => {
    if (!run_) return;
    skip.current = false;
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content');
    meta?.setAttribute('content', '#1C1C1E');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // Give the status bar back to the app's light or dark look.
      const dark = document.documentElement.dataset.theme === 'dark';
      meta?.setAttribute('content', dark ? '#131314' : before && before !== '#1C1C1E' ? before : '#FBFAF8');
      setRun(0);
    };
    const hard = window.setTimeout(finish, HARD_STOP);

    const geometry = (dotX: number, tail: number) => {
      track.current?.setAttribute('x1', String(tail));
      fill.current?.setAttribute('x1', String(tail));
      fill.current?.setAttribute('x2', String(Math.max(tail, dotX - 1)));
      dot.current?.setAttribute('cx', String(dotX));
    };

    if (reduced()) {
      // The finished lockup, a short hold, then a fade.
      geometry(DOT1, TAIL1);
      root.current?.classList.add('still');
      const t = window.setTimeout(finish, 900);
      return () => {
        clearTimeout(t);
        clearTimeout(hard);
      };
    }

    let raf = 0;
    let start = 0;
    let target: Target | null = null;
    let natural: { svg: DOMRect; word: DOMRect } | null = null;
    let skipAt = 0;

    const frame = (now: number) => {
      if (!start) start = now;
      const t = now - start;

      // A tap: a quick fade, whatever stage it's at.
      if (skip.current) {
        if (!skipAt) skipAt = now;
        const k = Math.min(1, (now - skipAt) / 200);
        if (root.current) root.current.style.opacity = String(1 - k);
        if (k >= 1) return finish();
        raf = requestAnimationFrame(frame);
        return;
      }

      // 1. Appear, still.
      if (lockup.current && t < RUN1) lockup.current.style.opacity = String(Math.min(1, t / SHOW));

      // Look for the page's eyebrow while the dot runs, so the hand-off knows where to go.
      if (!target && t < RUN1 - 100) target = findTarget();

      // 2. The dot runs the line, slow then fast, with contrails that grow with its speed.
      const p = run((t - RUN0) / (RUN1 - RUN0));
      const x = DOT0 + (DOT1 - DOT0) * p;
      const v = (run((t + 16 - RUN0) / (RUN1 - RUN0)) - p) * 26;
      const speed = t < RUN1 ? Math.min(1, v) : Math.max(0, 1 - (t - RUN1) / 260);

      // 3. Hand-off: the line's tail retracts behind the dot as the lockup glides into the eyebrow.
      const k = t >= RUN1 ? Math.min(1, (t - RUN1) / (END - RUN1)) : 0;
      const e = easeInOut(k);
      geometry(x, 2 + (TAIL1 - 2) * easeOut(k));

      trails.current.forEach((el, i) => {
        if (!el) return;
        const off = (i - 1) * 2.2 * speed;
        const len = Math.min(x + 30, 6 + 44 * speed * (i === 1 ? 1 : 0.75));
        const sx = x - len;
        el.setAttribute('d', `M${sx} ${VY + off} C${x - len * 0.4} ${VY + off} ${x - len * 0.15} ${VY + off * 0.3} ${x - R} ${VY}`);
        el.style.opacity = String(Math.min(1, speed * 1.5) * (i === 1 ? 0.7 : 0.4));
        el.style.strokeDashoffset = String(-t * 0.02);
      });

      if (t >= RUN1 && lockup.current && svg.current && word.current) {
        if (!natural) {
          natural = { svg: svg.current.getBoundingClientRect(), word: word.current.getBoundingClientRect() };
          if (target) lockup.current.style.color = target.color;
        }
        // The page may still be settling (fonts, data), so follow the eyebrow if it moves.
        if (target) target = findTarget() ?? target;
        if (target) {
          // The name lands on the eyebrow's text: left edges and vertical centers match, scaled to its width.
          const nw = natural.word;
          const tw = target.word;
          const s = tw.width / nw.width;
          const wx = tw.left - nw.left;
          const wy = tw.top + tw.height / 2 - (nw.top + (nw.height * s) / 2);
          word.current.style.transform = `translate(${wx * e}px, ${wy * e}px) scale(${1 + (s - 1) * e})`;

          // The glyph lands on the eyebrow's glyph (units 12..40 of ours onto its 28), or, where the eyebrow
          // hides its glyph (narrow phones), just left of the name, fading as it goes.
          const ns = natural.svg;
          const unit = ns.width / VW;
          const gs = target.glyph ? target.glyph.height / ns.height : s * 0.66;
          const gLeft = target.glyph ? target.glyph.left : tw.left - 7 - (VW - 12) * unit * gs;
          const gMid = target.glyph ? target.glyph.top + target.glyph.height / 2 : tw.top + tw.height / 2;
          const gx = gLeft - (ns.left + 12 * unit * gs);
          const gy = gMid - (ns.top + (ns.height * gs) / 2);
          svg.current.style.transform = `translate(${gx * e}px, ${gy * e}px) scale(${1 + (gs - 1) * e})`;
          if (!target.glyph) svg.current.style.opacity = String(1 - Math.min(1, k * 1.6));

          // Land, then hand over to the real eyebrow underneath.
          const land = (END - LAND - RUN1) / (END - RUN1);
          lockup.current.style.opacity = String(k < land ? 1 : 1 - (k - land) / (1 - land));
        } else {
          // No eyebrow on this page: fade out in place.
          lockup.current.style.opacity = String(1 - e);
        }
        // The dark tile stays up while the lockup travels, then clears as it lands, so nothing glides over content.
        if (root.current) root.current.style.backgroundColor = `rgba(28, 28, 30, ${1 - easeOut(Math.max(0, (k - 0.4) / 0.6))})`;
      }

      if (t >= END) finish();
      else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(hard);
    };
  }, [run_]);

  if (!run_) return null;
  return (
    <div
      key={run_}
      ref={root}
      className="intro"
      role="presentation"
      onPointerDown={() => {
        skip.current = true;
      }}
    >
      <div ref={lockup} className="intro-lockup">
        <svg ref={svg} className="intro-glyph" viewBox={`0 0 ${VW} 12`} aria-hidden="true">
          <line ref={track} x1={2} y1={VY} x2={38} y2={VY} className="intro-track" />
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              ref={(el) => {
                trails.current[i] = el;
              }}
              className="intro-trail"
              d=""
              strokeWidth={i === 1 ? 1.4 : 0.9}
            />
          ))}
          <line ref={fill} x1={2} y1={VY} x2={2} y2={VY} className="intro-fill" />
          <circle ref={dot} cx={DOT0} cy={VY} r={R} className="intro-dot" />
        </svg>
        <span ref={word} className="intro-word">
          Doin’ My Best
        </span>
      </div>
    </div>
  );
}
