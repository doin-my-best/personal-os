import { useEffect, useRef, useState } from 'react';
import './intro.css';

/*
 * The launch stinger. On a cold start the app icon's dark tile fills the screen and the logo comes to life:
 * the dot sets off along its line, picks up speed and white contrails, the name fades in, and then the line
 * lifts away into Today's day line while the app shows through. It plays once per session, a tap skips it,
 * and it can never outstay 3.5 seconds.
 */

const KEY = 'dmb-intro-played';
/** Timeline, in ms. */
const RUN = 1350; // the dot travels the line
const WORD = 1050; // the name starts to fade in
const EXIT = 1700; // the hand-off to the app begins
const END = 2250; // gone
const HARD_STOP = 3500;

/** The logo's drawing space. */
const W = 240;
const H = 48;
const Y = 24;
const X0 = 24;
const X1 = 216;

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function shouldPlay() {
  try {
    if (sessionStorage.getItem(KEY)) return false;
    sessionStorage.setItem(KEY, '1');
  } catch {
    /* private mode or blocked storage: play anyway */
  }
  return true;
}

/** Slow start, then accelerating: the dot "gets going". */
const ease = (t: number) => t * t * t * (0.35 + 0.65 * t);

export function Intro() {
  const [on, setOn] = useState(shouldPlay);
  const root = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLDivElement>(null);
  const fill = useRef<SVGLineElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const trails = useRef<(SVGPathElement | null)[]>([]);
  const word = useRef<HTMLDivElement>(null);
  const skip = useRef(0);

  useEffect(() => {
    if (!on) return;
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content');
    meta?.setAttribute('content', '#1C1C1E');
    const finish = () => {
      // Give the status bar back to the app's light or dark look.
      const dark = document.documentElement.dataset.theme === 'dark';
      meta?.setAttribute('content', dark ? '#131314' : before && before !== '#1C1C1E' ? before : '#FBFAF8');
      setOn(false);
    };
    const hard = window.setTimeout(finish, HARD_STOP);

    if (reduced()) {
      root.current?.classList.add('still');
      // The finished logo, as on the app icon: the dot a little past the middle.
      const x = X0 + (X1 - X0) * 0.62;
      fill.current?.setAttribute('x2', String(x));
      dot.current?.setAttribute('cx', String(x));
      const t = window.setTimeout(finish, 900);
      return () => {
        clearTimeout(t);
        clearTimeout(hard);
      };
    }

    let raf = 0;
    let start = 0;
    let target: { dx: number; dy: number; sx: number } | null = null;

    const frame = (now: number) => {
      if (!start) start = now;
      // A tap jumps straight to the hand-off.
      if (skip.current && now - start < EXIT) start = now - EXIT;
      const t = now - start;

      // 1. The dot runs the line, slow then fast.
      const p = ease(Math.min(1, t / RUN));
      const x = X0 + (X1 - X0) * p;
      fill.current?.setAttribute('x2', String(x));
      dot.current?.setAttribute('cx', String(x));

      // 2. Contrails grow with speed: three white trails, fanned slightly, converging on the dot.
      const v = t < RUN ? (ease(Math.min(1, (t + 16) / RUN)) - p) * 60 : Math.max(0, 1 - (t - RUN) / 400);
      const speed = Math.min(1, v);
      trails.current.forEach((el, i) => {
        if (!el) return;
        const off = (i - 1) * 5 * speed;
        const len = Math.min(x - X0, 30 + 150 * speed * (i === 1 ? 1 : 0.8));
        const sx = x - len;
        el.setAttribute('d', `M${sx} ${Y + off} C${x - len * 0.4} ${Y + off} ${x - len * 0.15} ${Y + off * 0.3} ${x - 2} ${Y}`);
        el.style.opacity = String(Math.min(1, speed * 1.4) * (i === 1 ? 0.75 : 0.45));
        el.style.strokeDashoffset = String(-t * 0.25);
      });

      // 3. The name fades in under the line.
      if (word.current) {
        const w = Math.min(1, Math.max(0, (t - WORD) / 400));
        word.current.style.opacity = String(t > EXIT ? Math.max(0, 1 - (t - EXIT) / 140) : w);
        word.current.style.transform = `translateY(${(1 - w) * 6}px)`;
      }

      // 4. Hand-off: the line lifts into Today's day line (or simply fades elsewhere) as the dark tile clears.
      if (t >= EXIT) {
        const k = Math.min(1, (t - EXIT) / (END - EXIT));
        const e = 1 - (1 - k) ** 3;
        if (!target && logo.current) {
          const line = document.querySelector('.ph .day-track');
          const r = line?.getBoundingClientRect();
          const l = logo.current.getBoundingClientRect();
          target =
            r && r.width > 40 && location.pathname.replace(/\/$/, '').endsWith('/os')
              ? { dx: r.left + r.width / 2 - (l.left + l.width / 2), dy: r.top + r.height / 2 - (l.top + l.height / 2), sx: r.width / l.width }
              : { dx: 0, dy: 0, sx: 1 };
        }
        if (target && logo.current) {
          logo.current.style.transform = `translate(${target.dx * e}px, ${target.dy * e}px) scale(${1 + (target.sx - 1) * e}, ${1 - 0.4 * e})`;
          logo.current.style.opacity = String(1 - Math.max(0, (k - 0.55) / 0.45));
        }
        // Keep the page covered while the line travels, then clear as it lands, so nothing slides over content.
        if (root.current) root.current.style.backgroundColor = `rgba(28, 28, 30, ${1 - Math.max(0, (k - 0.5) / 0.5)})`;
      }

      if (t >= END) finish();
      else raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(hard);
    };
  }, [on]);

  if (!on) return null;
  return (
    <div
      ref={root}
      className="intro"
      role="presentation"
      onPointerDown={() => {
        skip.current = 1;
      }}
    >
      <div className="intro-mark">
        <div ref={logo} className="intro-logo">
          <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
            <line x1={X0} y1={Y} x2={X1} y2={Y} className="intro-track" />
            {[0, 1, 2].map((i) => (
              <path
                key={i}
                ref={(el) => {
                  trails.current[i] = el;
                }}
                className="intro-trail"
                d=""
                strokeWidth={i === 1 ? 2.6 : 1.6}
              />
            ))}
            <line ref={fill} x1={X0} y1={Y} x2={X0} y2={Y} className="intro-fill" />
            <circle ref={dot} cx={X0} cy={Y} r={6.5} className="intro-dot" />
          </svg>
        </div>
        <div ref={word} className="intro-word">
          Doin’ My Best
        </div>
      </div>
    </div>
  );
}
