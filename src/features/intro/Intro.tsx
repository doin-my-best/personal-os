import { useEffect, useRef, useState } from "react";
import { type IntroMode, useSettings } from "../../settings";
import "./intro.css";

/*
 * The opening animation. The app icon's dark tile fills the screen with the same lockup as the page
 * eyebrow, just large: the day-line glyph with "Doin' My Best" beside it, readable from the first frame.
 *   1. 0 to 0.3s: line and name appear, still.
 *   2. 0.3 to 1.3s: the dot sets off slowly, speeds up, and grows white contrails while the name holds steady.
 *   3. 1.3 to 2.0s: the lockup shrinks and glides into the page's eyebrow as the dark tile clears.
 * A tap skips it, it can never outstay 3 seconds, and Settings decides how often it plays.
 *
 * Smoothness: every move is planned up front as a Web Animation on transform or opacity only, so the browser
 * runs it on its own, even while the app is still loading underneath. The one layout read (where the page's
 * eyebrow is) happens once, just before the hand-off.
 */

const MODE_KEY = "pos-intro-mode";
const DATE_KEY = "pos-intro-date";
const SESSION_KEY = "dmb-intro-played";
/** Ask for a replay from anywhere, e.g. Settings' "Play it now". */
export const playIntro = () => window.dispatchEvent(new Event("dmb:intro"));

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

const reduced = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Decided from local storage at startup, so there's no wait on the server. */
function shouldPlay() {
  try {
    const mode =
      (localStorage.getItem(MODE_KEY) as IntroMode | null) ?? "daily";
    if (mode === "off") return false;
    if (sessionStorage.getItem(SESSION_KEY)) return false;
    if (mode === "daily") {
      const today = localDay();
      if (localStorage.getItem(DATE_KEY) === today) return false;
      localStorage.setItem(DATE_KEY, today);
    }
    sessionStorage.setItem(SESSION_KEY, "1");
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

type Box = { left: number; top: number; width: number; height: number };
type Target = { word: Box; glyph: Box | null; color: string };

/** The real eyebrow brand on the current page, if there is one and it's on screen. */
function findTarget(): Target | null {
  const el = document.querySelector<HTMLElement>(".ph .brand-eyebrow");
  if (!el) return null;
  const text = [...el.childNodes].find(
    (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
  );
  if (!text) return null;
  const range = document.createRange();
  range.selectNodeContents(text);
  const w = range.getBoundingClientRect();
  if (!w.width) return null;
  const g = el.querySelector("svg")?.getBoundingClientRect();
  return {
    word: { left: w.left, top: w.top, width: w.width, height: w.height },
    glyph:
      g && g.width > 0
        ? { left: g.left, top: g.top, width: g.width, height: g.height }
        : null,
    color: getComputedStyle(el).color,
  };
}

/** Pixels per glyph unit: the glyph is 40 units wide and drawn 80px wide. */
const U = 2;
/** The longest a contrail gets, in units. */
const TRAIL_MAX = 50;
/** How finely the run is sampled into keyframes; the browser interpolates between them. */
const SAMPLES = 48;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const dotAt = (t: number) =>
  DOT0 + (DOT1 - DOT0) * run((t - RUN0) / (RUN1 - RUN0));
const speedAt = (t: number) => {
  if (t >= RUN1) return Math.max(0, 1 - (t - RUN1) / 260);
  const p = run((t - RUN0) / (RUN1 - RUN0));
  return Math.min(1, (run((t + 16 - RUN0) / (RUN1 - RUN0)) - p) * 26);
};

export function Intro() {
  const { data: settings } = useSettings();
  const [run_, setRun] = useState(() => (shouldPlay() ? 1 : 0));
  const root = useRef<HTMLDivElement>(null);
  const bg = useRef<HTMLDivElement>(null);
  const lockup = useRef<HTMLDivElement>(null);
  const glyph = useRef<HTMLDivElement>(null);
  const lead = useRef<HTMLDivElement>(null);
  const leadFill = useRef<HTMLDivElement>(null);
  const mainFill = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const trails = useRef<(HTMLDivElement | null)[]>([]);
  const word = useRef<HTMLSpanElement>(null);
  const skipRef = useRef<() => void>(() => {});

  // Remember the setting locally so the next cold start can decide instantly.
  useEffect(() => {
    if (!settings) return;
    try {
      localStorage.setItem(MODE_KEY, settings.introMode ?? "daily");
    } catch {}
  }, [settings]);

  // Let others know when it's on screen and when it's done (the intro tour waits for it).
  useEffect(() => {
    playing = run_ > 0;
    if (!run_) window.dispatchEvent(new Event("dmb:intro-done"));
  }, [run_]);

  // "Play it now" from Settings.
  useEffect(() => {
    const again = () => setRun((n) => n + 1);
    window.addEventListener("dmb:intro", again);
    return () => window.removeEventListener("dmb:intro", again);
  }, []);

  useEffect(() => {
    if (!run_) return;
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute("content");
    meta?.setAttribute("content", "#1C1C1E");
    const anims: Animation[] = [];
    const timers: number[] = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // Give the status bar back to the app's light or dark look.
      const dark = document.documentElement.dataset.theme === "dark";
      meta?.setAttribute(
        "content",
        dark ? "#131314" : before && before !== "#1C1C1E" ? before : "#FBFAF8",
      );
      setRun(0);
    };
    const cleanup = () => {
      anims.forEach((a) => a.cancel());
      timers.forEach((t) => clearTimeout(t));
    };
    timers.push(window.setTimeout(finish, HARD_STOP));
    const A = (
      el: Element | null | undefined,
      frames: Keyframe[],
      opts: KeyframeAnimationOptions,
    ) => {
      if (!el) return;
      anims.push(el.animate(frames, { fill: "both", ...opts }));
    };

    // A tap: a quick fade, whatever stage it's at.
    skipRef.current = () => {
      const a = root.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 200,
        fill: "forwards",
      });
      if (a) a.onfinish = finish;
      else finish();
    };

    if (reduced()) {
      // The finished lockup, a short hold, then a fade.
      root.current?.classList.add("still");
      timers.push(window.setTimeout(finish, 900));
      return cleanup;
    }

    const t0 = performance.now();

    // 1. Appear, still.
    A(lockup.current, [{ opacity: 0 }, { opacity: 1 }], {
      duration: SHOW,
      easing: "ease-out",
    });

    // 2. The run, sampled from the same curve as before into keyframes: the dot, the fill behind it (in two
    //    pieces, so the lead piece can fade at the hand-off), and contrails that grow with its speed.
    const span = RUN1 + 300 - RUN0;
    const dotF: Keyframe[] = [];
    const leadF: Keyframe[] = [];
    const mainF: Keyframe[] = [];
    const trailF: Keyframe[][] = [[], [], []];
    for (let i = 0; i <= SAMPLES; i++) {
      const t = RUN0 + (span * i) / SAMPLES;
      const offset = i / SAMPLES;
      const x = dotAt(t);
      const v = speedAt(t);
      dotF.push({ offset, transform: `translateX(${(x - R) * U}px)` });
      leadF.push({ offset, transform: `scaleX(${clamp01((x - 1 - 2) / 12)})` });
      mainF.push({
        offset,
        transform: `scaleX(${clamp01((x - 1 - 14) / (DOT1 - 1 - 14))})`,
      });
      for (let k = 0; k < 3; k++) {
        const len = Math.min(x + 30, 6 + 44 * v * (k === 1 ? 1 : 0.75));
        const off = (k - 1) * 2.2 * v;
        trailF[k].push({
          offset,
          transform: `translate(${(x - R * 0.6) * U}px, ${off * U}px) scaleX(${Math.max(0.001, len / TRAIL_MAX)})`,
          opacity: Math.min(1, v * 1.5) * (k === 1 ? 0.7 : 0.4),
        });
      }
    }
    const runOpts = { duration: span, delay: RUN0, easing: "linear" };
    A(dot.current, dotF, runOpts);
    A(leadFill.current, leadF, runOpts);
    A(mainFill.current, mainF, runOpts);
    trails.current.forEach((el, k) => A(el, trailF[k], runOpts));

    // 3. Hand-off. Read the page's eyebrow once, just before, then plan the glide into it.
    const handOff = () => {
      if (done) return;
      const late = Math.max(0, performance.now() - t0 - RUN1);
      const dur = END - RUN1;
      const opts = {
        duration: dur,
        delay: -Math.min(late, dur - 50),
        easing: "cubic-bezier(0.65, 0, 0.35, 1)",
      };
      const target = findTarget();
      // The lead piece of the line fades, so what lands is exactly the eyebrow's glyph.
      A(lead.current, [{ opacity: 1 }, { opacity: 0 }], {
        ...opts,
        easing: "ease-out",
        duration: dur * 0.6,
      });
      A(leadFill.current, [{ opacity: 1 }, { opacity: 0 }], {
        ...opts,
        easing: "ease-out",
        duration: dur * 0.6,
        composite: "add",
      });
      // The dark tile stays while the lockup travels, then clears as it lands.
      A(
        bg.current,
        [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }],
        { ...opts, easing: "ease-out" },
      );
      const land = (END - LAND - RUN1) / dur;
      if (target && lockup.current && glyph.current && word.current) {
        lockup.current.style.color = target.color;
        const nw = word.current.getBoundingClientRect();
        const ns = glyph.current.getBoundingClientRect();
        // The name lands on the eyebrow's text: left edges and vertical centers match, scaled to its width.
        const tw = target.word;
        const s = tw.width / nw.width;
        const wx = tw.left - nw.left;
        const wy = tw.top + tw.height / 2 - (nw.top + (nw.height * s) / 2);
        A(
          word.current,
          [
            { transform: "none" },
            { transform: `translate(${wx}px, ${wy}px) scale(${s})` },
          ],
          opts,
        );
        // The glyph lands on the eyebrow's glyph (units 12..40 of ours onto its 28), or, where the eyebrow hides
        // its glyph (narrow phones), just left of the name, fading as it goes.
        const unit = ns.width / VW;
        const gs = target.glyph ? target.glyph.height / ns.height : s * 0.66;
        const gLeft = target.glyph
          ? target.glyph.left
          : tw.left - 7 - (VW - 12) * unit * gs;
        const gMid = target.glyph
          ? target.glyph.top + target.glyph.height / 2
          : tw.top + tw.height / 2;
        const gx = gLeft - (ns.left + 12 * unit * gs);
        const gy = gMid - (ns.top + (ns.height * gs) / 2);
        const gFrames: Keyframe[] = [
          { transform: "none" },
          { transform: `translate(${gx}px, ${gy}px) scale(${gs})` },
        ];
        if (!target.glyph) {
          gFrames[0].opacity = 1;
          gFrames[1].opacity = 0;
        }
        A(glyph.current, gFrames, opts);
        // Land, then hand over to the real eyebrow underneath.
        A(
          lockup.current,
          [{ opacity: 1 }, { opacity: 1, offset: land }, { opacity: 0 }],
          { ...opts, easing: "linear", composite: "replace" },
        );
      } else {
        // No eyebrow on this page: fade out in place.
        A(lockup.current, [{ opacity: 1 }, { opacity: 0 }], opts);
      }
      timers.push(window.setTimeout(finish, Math.max(0, dur - late)));
    };
    timers.push(window.setTimeout(handOff, RUN1));
    return cleanup;
  }, [run_]);

  if (!run_) return null;
  return (
    <div
      key={run_}
      ref={root}
      className="intro"
      role="presentation"
      onPointerDown={() => skipRef.current()}
    >
      <div ref={bg} className="intro-bg" />
      <div ref={lockup} className="intro-lockup">
        <div ref={glyph} className="intro-glyph" aria-hidden="true">
          <div ref={lead} className="ig-track ig-lead" />
          <div className="ig-track ig-main" />
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              ref={(el) => {
                trails.current[i] = el;
              }}
              className={`ig-trail${i === 1 ? " mid" : ""}`}
            />
          ))}
          <div ref={leadFill} className="ig-fill ig-lead" />
          <div ref={mainFill} className="ig-fill ig-main" />
          <div ref={dot} className="ig-dot" />
        </div>
        <span ref={word} className="intro-word">
          Doin’ My Best
        </span>
      </div>
    </div>
  );
}
