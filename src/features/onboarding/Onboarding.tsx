import { type CSSProperties, type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, useAct } from '../../api';
import { AREA_COLORS, useAreas } from '../../areas';
import { Brand } from '../../components/Brand';
import { Icon, type IconName } from '../../components/Icon';
import { useSettings } from '../../settings';
import { comet } from '../timeline/styles/Comet';
import { StyleBox } from '../timeline/TimelineLayer';
import type { AreaShare } from '../timeline/types';
import { fmtMinutes } from '../../lib/clock';
import './onboarding.css';

/*
 * The intro tour: a short deck that explains each part of the app. It opens on its own once per account,
 * after the opening animation, and again any time from Settings. Swipe, use the arrow keys, or tap Next and Back.
 */

const SEEN_KEY = 'pos-onboarded';
/** Open the tour from anywhere, e.g. the Intro tour row in Settings. */
export const playOnboarding = () => window.dispatchEvent(new Event('dmb:onboarding'));

const C = AREA_COLORS;

type Slide = {
  id: string;
  title: string;
  text: ReactNode;
  art: ReactNode;
  icon?: IconName;
  /** Where this lives in the app (a tab, the + button), shown as a small tab-like label over the title. */
  where?: string;
  hint?: string;
  /** A friendly push to the next slide, under the words (the welcome). */
  nudge?: string;
  /** Words first, picture under them. */
  artBelow?: boolean;
};


/** One day line, drawn with the real Comet style: the dot is the time, the trail is what you've done. */

const MIX: AreaShare[] = [
  { id: 'a', color: C[0], share: 0.5 },
  { id: 'b', color: C[2], share: 0.3 },
  { id: 'c', color: C[4], share: 0.2 },
];

/** One day line, drawn with the real Comet style: the dot is the time, the trail is what you've done. */

function DayLine({ at, progress, label, done, still, mix = MIX }: { at: number; progress: number; label: string; done: string; still: boolean; mix?: AreaShare[] }) {
  return (
    <div className="ob-day">
      <span className="ob-day-when">{label}</span>
      <span className="ob-day-stage">
        <span className="tl-tile-track">
          <span className="tl-tile-fill" style={{ width: `${at * 100}%` }} />
          <StyleBox style={comet} nowAt={at} progress={progress} mix={mix} still={still} />
          <span className="tl-tile-dot" style={{ left: `${at * 100}%` }} />
        </span>
      </span>
      <span className="ob-day-done">{done}</span>
    </div>
  );
}

/** The same day at three points: as it goes on and more gets done, the trail grows. */
/** The same day at three points: as it goes on and more gets done, the trail grows. */
function DayArt({ still, end = false }: { still: boolean; end?: boolean }) {
  if (end) return <Mountain still={still} />;
  return (
    <div className="ob-days" aria-hidden="true">
      <DayLine at={0.3} progress={0.2} label="9 AM" done="2 done" still={still} />
      <DayLine at={0.58} progress={0.55} label="1 PM" done="5 done" still={still} />
      <DayLine at={0.86} progress={0.9} label="6 PM" done="9 done" still={still} />
    </div>
  );
}

/**
 * The last slide: three days up a mountain. Each day the line runs from morning to evening while a dashed
 * trail climbs a little farther, Monday to a first camp, Tuesday to a second, Wednesday to the summit and a
 * small flag. Earlier days stay on the mountain, so the small steps add up. Everything is set directly on the
 * drawing each frame (no re-rendering), and it only runs while the slide is showing.
 */
const MTN_DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY'];
const MTN_DAY = 2.9;
const MTN_TURN = 0.5;
const MTN_LOOP = MTN_DAY * 3 + 1.8;
const MTN_STOPS = [0, 0.37, 0.61, 1];
const TRAIL =
  'M70 196 C 120 196, 170 190, 160 176 C 150 162, 100 168, 104 152 C 108 138, 150 140, 146 124 C 143 112, 122 112, 126 96 C 127 90, 128 86, 128 82';
function Mountain({ still }: { still: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const q = <T extends Element>(sel: string) => svg.querySelector<T>(sel)!;
    const guide = q<SVGPathElement>('.mt-guide');
    const trail = q<SVGPathElement>('.mt-trail');
    const hiker = q<SVGCircleElement>('.mt-hiker');
    const tents = [q<SVGGElement>('.mt-tent1'), q<SVGGElement>('.mt-tent2')];
    const flag = q<SVGGElement>('.mt-flag');
    const pen = q<SVGPathElement>('.mt-pen');
    const sun = q<SVGCircleElement>('.mt-sun');
    const dot = q<SVGCircleElement>('.mt-dot');
    const fill = q<SVGLineElement>('.mt-fill');
    const tod = q<SVGTextElement>('.mt-tod');
    const dayA = q<SVGTextElement>('.mt-dayA');
    const dayB = q<SVGTextElement>('.mt-dayB');
    const pips = [...svg.querySelectorAll<SVGCircleElement>('.mt-pip')];
    const veil = q<SVGRectElement>('.mt-veil');
    const L = guide.getTotalLength();
    // Points along the trail, worked out once so each frame only looks them up.
    const pts = Array.from({ length: 201 }, (_, i) => guide.getPointAtLength((L * i) / 200));
    const at = (len: number) => pts[Math.max(0, Math.min(200, Math.round((len / L) * 200)))];
    const sm = (k: number) => {
      const u = Math.max(0, Math.min(1, k));
      return u * u * (3 - 2 * u);
    };
    const back = (k: number) => {
      const u = Math.max(0, Math.min(1, k));
      return 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
    };
    const dashes = (len: number) => {
      let d = '';
      for (let a = 0; a < len; a += 10) {
        const p1 = at(a);
        const p2 = at(Math.min(len, a + 5));
        d += `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}L${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      }
      return d;
    };
    const say = (el: SVGTextElement, text: string) => {
      if (el.textContent !== text) el.textContent = text;
    };
    const draw = (t: number, s: number) => {
      const done = t >= MTN_DAY * 3;
      const d = done ? 2 : Math.floor(t / MTN_DAY);
      const local = done ? MTN_DAY : t - d * MTN_DAY;
      const p = done
        ? 1
        : d === 0
          ? Math.max(0, Math.min(1, (local - 0.15) / (MTN_DAY - 0.4)))
          : Math.max(0, Math.min(1, (local - MTN_TURN) / (MTN_DAY - MTN_TURN - 0.25)));
      const e = sm(p);
      const along = L * (MTN_STOPS[d] + (MTN_STOPS[d + 1] - MTN_STOPS[d]) * e);
      trail.setAttribute('d', dashes(along));
      const h = at(along);
      hiker.setAttribute('cx', h.x.toFixed(1));
      hiker.setAttribute('cy', h.y.toFixed(1));
      tents.forEach((tent, i) => {
        const k = d > i ? 1 : d === i ? back((p - 0.9) / 0.1) : 0;
        tent.style.opacity = k > 0 ? '1' : '0';
        tent.style.transform = `scale(${Math.max(0.01, k)})`;
      });
      const fl = done ? 1 : d === 2 ? back((p - 0.9) / 0.1) : 0;
      flag.style.opacity = fl > 0 ? '1' : '0';
      flag.style.transform = `translateY(${((1 - fl) * 8).toFixed(2)}px)`;
      pen.setAttribute('d', `M128 59 Q135 ${(61 + Math.sin(s * 3) * 1.2).toFixed(2)} 143 63 Q135 ${(65 + Math.sin(s * 3 + 1) * 1.2).toFixed(2)} 128 67 Z`);
      const rise = done ? 1 : d === 2 ? sm((p - 0.6) / 0.4) : 0;
      sun.setAttribute('cy', (96 - 26 * rise).toFixed(1));
      sun.style.opacity = (0.35 + 0.65 * rise).toFixed(3);
      const dx = 40 + 240 * e;
      dot.setAttribute('cx', dx.toFixed(1));
      fill.setAttribute('x2', dx.toFixed(1));
      dot.style.opacity = d > 0 && !done && local < MTN_TURN ? sm(local / MTN_TURN).toFixed(3) : '1';
      say(tod, done ? 'Made it' : p < 0.34 ? 'Morning' : p < 0.67 ? 'Afternoon' : 'Evening');
      // The day's name slides in as each new day starts.
      const tk = d > 0 && !done ? sm(local / MTN_TURN) : 1;
      say(dayA, MTN_DAYS[d]);
      if (tk >= 1) {
        dayA.style.transform = '';
        dayA.style.opacity = '1';
        dayB.style.opacity = '0';
      } else {
        say(dayB, MTN_DAYS[d - 1]);
        dayB.style.opacity = (1 - tk).toFixed(3);
        dayB.style.transform = `translateX(${(-30 * tk).toFixed(1)}px)`;
        dayA.style.opacity = tk.toFixed(3);
        dayA.style.transform = `translateX(${(30 * (1 - tk)).toFixed(1)}px)`;
      }
      pips.forEach((c, i) => c.classList.toggle('on', i <= d));
      const fade = t > MTN_LOOP - 0.5 ? sm((t - (MTN_LOOP - 0.5)) / 0.5) : t < 0.3 ? 1 - sm(t / 0.3) : 0;
      veil.style.opacity = fade.toFixed(3);
    };
    if (still) {
      draw(MTN_DAY * 3 + 0.5, 0);
      return;
    }
    let raf = 0;
    let t0 = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Only runs while you're on the slide, and starts on Monday each time you arrive.
      if (!svg.closest('.ob-slide')?.classList.contains('on')) {
        t0 = now;
        return;
      }
      const s = (now - t0) / 1000;
      draw(s % MTN_LOOP, s);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [still]);
  return (
    <svg ref={ref} className="ob-mountain" viewBox="0 28 320 280" aria-hidden="true">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle className="mt-sun" cx="236" cy="96" r="16" fill="rgba(240,190,90,.24)" stroke="none" />
        <polygon points="40,200 128,78 168,128 196,98 280,200" className="mt-land" stroke="none" />
        <polyline points="40,200 128,78 168,128 196,98 280,200" className="mt-ink" strokeWidth="2" />
        <line x1="28" y1="200" x2="292" y2="200" className="mt-ground" strokeWidth="1.5" />
        <path className="mt-guide" d={TRAIL} stroke="none" />
        <path className="mt-trail mt-ink" strokeWidth="2" />
        <polyline points="112,100 128,78 144,100 136,96 128,104 120,96 112,100" className="mt-ink mt-snow" strokeWidth="1.4" />
        {[
          [178, 181, 'mt-tent1'],
          [87, 154, 'mt-tent2'],
        ].map(([x, y, cls]) => (
          <g key={cls} transform={`translate(${x} ${y})`}>
            <g className={`mt-tent ${cls}`}>
              <path d="M-8 0 L0 -11 L8 0 Z" className="mt-ink mt-tint" strokeWidth="1.6" />
              <path d="M0 -11 V0" className="mt-ink" strokeWidth="1.2" />
            </g>
          </g>
        ))}
        <g className="mt-flag">
          <line x1="128" y1="80" x2="128" y2="58" className="mt-ink" strokeWidth="1.8" />
          <path className="mt-pen" d="M128 59 L143 63 L128 67 Z" stroke="none" />
        </g>
        <circle className="mt-hiker" r="4.5" strokeWidth="2" />
      </g>
      <clipPath id="mt-days">
        <rect x="0" y="222" width="320" height="30" />
      </clipPath>
      <g clipPath="url(#mt-days)">
        <text className="mt-day mt-dayA" x="160" y="244" textAnchor="middle">
          MONDAY
        </text>
        <text className="mt-day mt-dayB" x="160" y="244" textAnchor="middle" style={{ opacity: 0 }}>
          TUESDAY
        </text>
      </g>
      <line x1="40" y1="270" x2="280" y2="270" className="mt-ground" strokeWidth="2.5" strokeLinecap="round" />
      <line className="mt-fill mt-ink" x1="40" y1="270" x2="40" y2="270" strokeWidth="2.5" strokeLinecap="round" />
      <circle className="mt-dot" cx="40" cy="270" r="6" />
      <text className="mt-tod" x="40" y="296">
        Morning
      </text>
      {[262, 271, 280].map((x) => (
        <circle key={x} className="mt-pip" cx={x} cy="292" r="3" />
      ))}
      <rect className="mt-veil" x="0" y="28" width="320" height="280" />
    </svg>
  );
}

/** A small Today made of tiles: weather and habits side by side, then the day's tasks with a starred pick. */
function TodayArt({ still }: { still: boolean }) {
  // The morning goes by: a task, a habit, another task, then the starred pick, a pause, and again.
  const step = useTick(1300, 7, still);
  const at = still ? 2 : step;
  const rows: [string, boolean, string, boolean][] = [
    ['Draft the newsletter', at >= 4, C[2], true],
    ['Call the dentist', at >= 1, C[0], false],
    ['Pick up dry cleaning', at >= 3, C[4], false],
  ];
  return (
    <div className="ob-today-tiles" aria-hidden="true">
      <div className="ob-mini">
        <span className="ob-mini-h">Weather</span>
        <span className="ob-mini-wx">
          <Icon name="sun" size={18} /> 41°
        </span>
      </div>
      <div className="ob-mini">
        <span className="ob-mini-h">Habits</span>
        <span className="ob-mini-habits">
          <i className="on" style={{ '--c': C[0] } as CSSProperties} />
          <i className="on" style={{ '--c': C[2] } as CSSProperties} />
          <i className={at >= 2 ? 'on' : undefined} style={{ '--c': C[4] } as CSSProperties} />
        </span>
      </div>
      <div className="ob-mini wide">
        <span className="ob-mini-h">Today</span>
        {rows.map(([t, done, c, star]) => (
          <div key={t} className={`ob-row${done ? ' done' : ''}`}>
            <span className="ob-check" style={{ '--c': c } as CSSProperties}>
              {done ? <Icon name="check" size={12} /> : star ? <Icon name="star" size={11} /> : null}
            </span>
            <span className="ob-row-text">{t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TasksArt() {
  return (
    <div className="ob-tasks" aria-hidden="true">
      <CatchUpDeck />
    </div>
  );
}

/* A little Catch up deck: cards from earlier swipe off to Today, Done, Later, and Nevermind, on a loop. */
const DECK: { title: string; area: string; color: string; when: string; go: 'today' | 'done' | 'later' | 'never' }[] = [
  { title: 'Order the banner', area: 'Work', color: C[0], when: 'Planned for yesterday', go: 'today' },
  { title: 'Send the site photos', area: 'Work', color: C[0], when: 'Planned for yesterday', go: 'done' },
  { title: 'Patch the guest room walls', area: 'Home', color: C[2], when: 'Planned for last Friday', go: 'later' },
  { title: 'Return the old router', area: 'Home', color: C[2], when: 'Planned about a week ago', go: 'never' },
];
const GO = {
  today: { x: 1, y: 0, r: 12, label: 'Today' },
  done: { x: -1, y: 0, r: -12, label: 'Done' },
  later: { x: 0, y: -1, r: 0, label: 'Later' },
  never: { x: 0, y: 1, r: 0, label: 'Nevermind' },
} as const;
const PER = 2.2;
const LOOP = PER * DECK.length + 0.5;

function CatchUpDeck() {
  const stage = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const t0 = performance.now();
    const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const frame = (now: number) => {
      const T = ((now - t0) / 1000) % LOOP;
      const w = stage.current?.clientWidth ?? 300;
      const reset = T > PER * DECK.length - 0.3;
      const back = reset ? clamp((T - PER * DECK.length + 0.3) / 0.45) : 0;
      DECK.forEach((c, i) => {
        const el = cards.current[i];
        if (!el) return;
        const g = GO[c.go];
        const start = i * PER;
        const lean = clamp((T - start - 0.3) / 0.6);
        const fly = ease(clamp((T - start - 0.9) / 0.7));
        const depth = reset ? i : Math.max(0, i - Math.floor(T / PER));
        const nudge = lean * (1 - fly) * 14;
        const x = reset ? 0 : g.x * (nudge + fly * w * 0.9);
        const y = reset ? i * 7 : g.y * (nudge + fly * 160) + depth * 7;
        const r = reset ? 0 : g.r * (fly + lean * 0.15);
        el.style.transform = `translate(${x}px, ${y}px) rotate(${r}deg) scale(${1 - depth * 0.04})`;
        el.style.opacity = String(reset ? back : T > start + 1.6 ? 0 : 1 - fly * 0.9);
        el.style.setProperty('--tag', String(reset ? 0 : Math.min(1, lean * 1.4)));
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="ob-cu" ref={stage}>
      {/* Faint directions behind the deck: where a card can go. */}
      <span className="ob-cu-dir left">
        <Icon name="chevronLeft" size={13} /> Done
      </span>
      <span className="ob-cu-dir down">
        <Icon name="arrowDown" size={13} /> Nevermind
      </span>
      <span className="ob-cu-dir up">
        <Icon name="arrowUp" size={13} /> Later
      </span>
      <span className="ob-cu-dir right">
        Today <Icon name="chevronRight" size={13} />
      </span>
      {DECK.map((c, i) => (
        <div key={c.title} className={`ob-cu-card go-${c.go}`} ref={(el) => void (cards.current[i] = el)} style={{ zIndex: 10 - i, transform: `translateY(${i * 7}px) scale(${1 - i * 0.04})` }}>
          <span className="ob-cu-tag">{GO[c.go].label}</span>
          <span className="ob-cu-meta">
            <span style={{ color: c.color }}>● {c.area}</span>
            <span>{c.when}</span>
          </span>
          <span className="ob-cu-title">{c.title}</span>
        </div>
      ))}
    </div>
  );
}

const PHRASE = 'Lunch with Pat Friday at noon';
const WHEN = ['Friday', 'at noon'];

/**
 * A little quick-add field that types a plain-English event, then shows how it was read: the day and time light
 * up, turn into chips, and a dot lands on Friday. It loops while the slide is up.
 */
function CalendarArt() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const total = PHRASE.length;
    let i = 0;
    const id = window.setInterval(() => {
      i = (i + 1) % (total + 70);
      setN(Math.min(i, total + 1));
    }, 45);
    return () => clearInterval(id);
  }, []);
  const typed = PHRASE.slice(0, n);
  const read = n > PHRASE.length;
  // Show the day and time picked out of the sentence once it's all typed.
  const parts: ReactNode[] = [];
  if (read) {
    let rest = PHRASE;
    for (const w of WHEN) {
      const k = rest.indexOf(w);
      parts.push(rest.slice(0, k), <b key={w}>{w}</b>);
      rest = rest.slice(k + w.length);
    }
    parts.push(rest);
  }
  const dots: Record<number, string[]> = { 3: [C[0]], 6: [C[2], C[3]], 9: [C[0]], 12: [C[4]], 16: [C[2]], 19: [C[0], C[4]] };
  return (
    <div className="ob-card ob-cal" aria-hidden="true">
      <div className={`ob-quick${read ? ' read' : ''}`}>
        <Icon name="plus" size={14} />
        <span className="ob-typed">
          {read ? parts : typed}
          {!read && <i className="ob-caret" />}
        </span>
      </div>
      <div className={`ob-parsed${read ? ' on' : ''}`}>
        <span>
          <Icon name="calendar" size={12} /> Friday
        </span>
        <span>
          <Icon name="clock" size={12} /> {fmtMinutes(720)}
        </span>
      </div>
      <div className="ob-month">
        {Array.from({ length: 21 }, (_, i) => (
          <span key={i} className={i === 6 ? 'on' : ''}>
            {i + 1}
            <em>
              {(dots[i] ?? []).map((c, k) => (
                <i key={k} style={{ background: c }} />
              ))}
              {i === 10 && read && <i className="ob-newdot" style={{ background: C[1] }} />}
            </em>
          </span>
        ))}
      </div>
      <div className="ob-sources">
        <span>Works with</span>
        {['Google', 'Outlook', 'iCloud'].map((n) => (
          <b key={n}>{n}</b>
        ))}
      </div>
    </div>
  );
}

function PlusArt() {
  const things: IconName[] = ['tasks', 'calendar', 'notes', 'people'];
  return (
    <div className="ob-plus" aria-hidden="true">
      <span className="ob-ring outer">
        {C.slice(0, 6).map((c, i) => (
          <i key={c} style={{ background: c, '--a': `${i * 60 - 90}deg` } as CSSProperties} />
        ))}
      </span>
      <span className="ob-ring inner">
        {things.map((t, i) => (
          <b key={t} style={{ '--a': `${i * 90 - 135}deg` } as CSSProperties}>
            <Icon name={t} size={16} />
          </b>
        ))}
      </span>
      <span className="ob-plus-btn">
        <Icon name="plus" size={26} />
      </span>
    </div>
  );
}

/* ---------- What we believe ---------- */

const VALUES: { icon: IconName; title: string; line: string }[] = [
  { icon: 'trophy', title: 'Celebrate your wins', line: 'Don’t bury them under what’s left.' },
  { icon: 'clock', title: 'Nothing is ever overdue', line: 'Things just wait for you.' },
  { icon: 'download', title: 'Your data is yours', line: 'Export it to Markdown any time.' },
  { icon: 'lock', title: 'Private by default', line: 'Nothing is shared unless you share it.' },
  { icon: 'box', title: 'Only what you need', line: 'Turn features on or off any time.' },
  { icon: 'heart', title: 'You don’t have to be perfect', line: 'Just do your best.' },
];

/** Counts 0, 1, 2… every `ms`, wrapping at `n`. Stands still when motion is off. */
function useTick(ms: number, n: number, still = false) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (still) return;
    const id = window.setInterval(() => setI((x) => (x + 1) % n), ms);
    return () => clearInterval(id);
  }, [ms, n, still]);
  return i;
}

function ValuesArt({ still }: { still: boolean }) {
  // A soft fill steps down the list, one promise at a time.
  const at = useTick(1800, VALUES.length, still);
  return (
    <ul className="ob-values-list" aria-hidden="true">
      {VALUES.map((v, i) => (
        <li key={v.title} className={!still && i === at ? 'on' : undefined}>
          <Icon name={v.icon} size={18} />
          <span>
            <b>{v.title}</b>
            <span>{v.line}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const MORE: [IconName, string][] = [
  ['notes', 'Notes'],
  ['sun', 'Daybreak'],
  ['people', 'People'],
  ['leaf', 'Habits'],
  ['cloudSun', 'Weather'],
  ['sparkle', 'Recap'],
  ['hobbies', 'Hobbies'],
  ['cart', 'Groceries'],
];
/** Which tile flips next, one at a time: some come on, some go off, Notes always stays. */
const FLIPS = ['People', 'Hobbies', 'Weather', 'Groceries', 'Recap', 'People', 'Weather', 'Hobbies', 'Recap', 'Groceries'];
const START_OFF = new Set(['People', 'Hobbies', 'Groceries']);

function MoreArt({ still }: { still: boolean }) {
  const step = useTick(1100, FLIPS.length * 2, still);
  const off = new Set(START_OFF);
  // Replay the flips up to now; after one full pass every flipped tile is back where it began.
  for (let k = 0; k < step; k++) {
    const name = FLIPS[k % FLIPS.length];
    if (off.has(name)) off.delete(name);
    else off.add(name);
  }
  return (
    <div className="ob-more" aria-hidden="true">
      {MORE.map(([icon, label]) => (
        <div key={label} className={`ob-tile${off.has(label) ? ' off' : ''}`}>
          <Icon name={icon} size={18} />
          <span>{label}</span>
        </div>
      ))}
      <div className="ob-tile ob-tile-more">
        <Icon name="plus" size={18} />
        <span>And more</span>
      </div>
    </div>
  );
}

/**
 * For a brand-new account: what to call you, and which starter areas to keep. Shown as one slide near the
 * end of the tour, and saved when the tour closes.
 */
function SetupArt({
  name,
  setName,
  keep,
  toggle,
}: {
  name: string;
  setName: (v: string) => void;
  keep: Set<string>;
  toggle: (id: string) => void;
}) {
  const { areas } = useAreas();
  return (
    <div className="ob-setup">
      <label className="ob-setup-name">
        <span className="small faint">Your first name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" placeholder="Alex" />
      </label>
      <div className="ob-setup-areas" role="group" aria-label="Areas to keep">
        <span className="small faint">Areas to start with</span>
        <div className="ob-chips">
          {areas.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`ob-chip${keep.has(a.id) ? ' on' : ''}`}
              style={{ '--c': a.color } as CSSProperties}
              aria-pressed={keep.has(a.id)}
              onClick={() => toggle(a.id)}
            >
              <Icon name={keep.has(a.id) ? 'check' : 'plus'} size={14} /> {a.name}
            </button>
          ))}
        </div>
        <span className="small faint">You can rename, add, or remove areas any time in Settings.</span>
      </div>
    </div>
  );
}

const slides = (still: boolean, setup?: Slide): Slide[] => [
  {
    id: 'welcome',
    nudge: 'Let’s show you around · 30 seconds',
    title: 'Welcome',
    text: (
      <>
        The line at the top of every page follows your day, and its trail grows with every task you finish, so <b>you can always see how far you’ve come.</b>
      </>
    ),
    art: <DayArt still={still} />,
  },
  {
    id: 'today',
    icon: 'today',
    where: 'Today tab',
    title: 'Today',
    text: <>Your day at a glance, made of tiles you pick and arrange. Start the morning with Daybreak to plan your day in a minute.</>,
    art: <TodayArt still={still} />,
  },
  {
    id: 'catchup',
    icon: 'tasks',
    where: 'Tasks tab',
    title: 'Catch up',
    text: <>Tasks live in the areas of your life. When some slip by, swipe through them: today, done, later, or nevermind. Nothing is ever overdue.</>,
    art: <TasksArt />,
  },
  {
    id: 'calendar',
    icon: 'calendar',
    where: 'Calendar tab',
    title: 'Calendar',
    text: (
      <>
        Got plans? Just type them in. Bring your other calendars along, too.
      </>
    ),
    art: <CalendarArt />,
  },
  {
    id: 'plus',
    icon: 'plus',
    where: 'The + button',
    title: 'Add anything',
    text: <>Tap it any time to add a task, event, note, or person.</>,
    art: <PlusArt />,
  },
  {
    id: 'more',
    icon: 'settings',
    where: 'Settings',
    title: 'Notes & more',
    text: <>Your notes are always close at hand. Other features are there when you need them, and out of the way when you don’t.</>,
    art: <MoreArt still={still} />,
  },
  {
    id: 'values',
    title: 'What we believe',
    text: <>Under all of it, a few promises this app will always keep.</>,
    art: <ValuesArt still={still} />,
    artBelow: true,
  },
  ...(setup ? [setup] : []),
  {
    id: 'go',
    title: 'Doin’ your best',
    text: <>You won’t get to everything, and you don’t have to. Just do your best today. That’s what counts.</>,
    art: <DayArt still={still} end />,
    hint: 'You can find this tour again in Settings.',
  },
];


const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function Onboarding() {
  const { data: settings } = useSettings();
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [dx, setDx] = useState(0);
  const drag = useRef<{ x: number; y: number; id: number; horizontal: boolean | null } | null>(null);
  const width = useRef(1);
  const shell = useRef<HTMLDivElement>(null);
  const auto = useRef(false);
  const { areas } = useAreas();
  // A new account (not the owner's, no name yet) gets the "make it yours" slide.
  const newcomer = !!settings && !settings.isOwner && !settings.name;
  const [name, setName] = useState('');
  const [drop, setDrop] = useState<Set<string>>(new Set());
  const keep = new Set(areas.map((a) => a.id).filter((id) => !drop.has(id)));
  const toggle = (id: string) =>
    setDrop((d) => {
      const n = new Set(d);
      if (n.has(id)) n.delete(id);
      else if (areas.length - n.size > 1) n.add(id); // At least one area stays.
      return n;
    });
  const still = reduced();
  const setupSlide: Slide | undefined = newcomer
    ? {
        id: 'you',
        title: 'Make it yours',
        text: <>What should we call you, and which areas of life do you want to start with?</>,
        art: <SetupArt name={name} setName={setName} keep={keep} toggle={toggle} />,
        artBelow: true,
      }
    : undefined;
  const SLIDES = slides(still, setupSlide);
  const COUNT = SLIDES.length;

  // Once per account. The sign-in state (which the app already waits for before it paints anything) says
  // whether the tour is still to come, so it opens with the first frame, underneath the opening animation
  // if that's playing, and Today never flashes up first. Settings confirm it later as a backstop.
  const { data: authState } = useQuery<{ tour?: boolean }>({ queryKey: ['auth'], queryFn: () => api('/api/auth/state'), staleTime: Infinity });
  const pending = !!authState?.tour || (!!settings && !settings.onboardingSeen);
  useEffect(() => {
    if (auto.current) return;
    if (settings?.onboardingSeen) {
      try {
        localStorage.setItem(SEEN_KEY, '1');
      } catch {}
      return;
    }
    // The account says whether it's seen the tour, not the device: someone new signing up on a phone
    // that's been used before still gets it.
    if (!pending) return;
    auto.current = true;
    setAt(0);
    setOpen(true);
  }, [pending, settings?.onboardingSeen]);

  // From Settings.
  useEffect(() => {
    const again = () => {
      setAt(0);
      setDx(0);
      setOpen(true);
    };
    window.addEventListener('dmb:onboarding', again);
    return () => window.removeEventListener('dmb:onboarding', again);
  }, []);

  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => {
    // A gentle fade back to the app (straight away with Reduce Motion).
    if (reduced()) setOpen(false);
    else {
      setLeaving(true);
      window.setTimeout(() => {
        setOpen(false);
        setLeaving(false);
      }, 280);
    }
    // Land back at the top of Today, not wherever a phone keyboard or a late-loading card left the page.
    // Hold it there for a moment while things settle, unless they start scrolling themselves.
    (document.activeElement as HTMLElement | null)?.blur?.();
    let touched = false;
    const mine = () => (touched = true);
    window.addEventListener('wheel', mine, { once: true, passive: true });
    window.addEventListener('touchstart', mine, { once: true, passive: true });
    window.addEventListener('keydown', mine, { once: true });
    for (const ms of [0, 320, 700, 1200]) window.setTimeout(() => !touched && window.scrollTo(0, 0), ms);
    window.setTimeout(() => {
      window.removeEventListener('wheel', mine);
      window.removeEventListener('touchstart', mine);
      window.removeEventListener('keydown', mine);
    }, 1300);
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {}
    const body: Record<string, unknown> = {};
    if (!settings?.onboardingSeen) body.onboardingSeen = true;
    if (newcomer && name.trim()) body.name = name.trim();
    if (Object.keys(body).length) void act({ path: '/api/settings', method: 'PATCH', body }).catch(() => {});
    // Areas they switched off go away (a new account has nothing in them yet).
    if (newcomer) for (const id of drop) void act({ path: `/api/areas/${encodeURIComponent(id)}`, method: 'DELETE', predict: false }).catch(() => {});
  }, [act, settings?.onboardingSeen, newcomer, name, drop]);

  const go = useCallback((n: number) => setAt(Math.max(0, Math.min(COUNT - 1, n))), [COUNT]);

  useEffect(() => {
    if (!open) return;
    shell.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Arrow keys move the cursor while you're typing your name.
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea') && e.key !== 'Escape') return;
      if (e.key === 'ArrowRight') go(at + 1);
      else if (e.key === 'ArrowLeft') go(at - 1);
      else if (e.key === 'Escape') close();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prev;
    };
  }, [open, at, go, close]);

  if (!open) return null;

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    width.current = e.currentTarget.clientWidth || 1;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, horizontal: null };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const x = e.clientX - d.x;
    const y = e.clientY - d.y;
    if (d.horizontal === null && Math.hypot(x, y) > 8) {
      d.horizontal = Math.abs(x) > Math.abs(y);
      if (d.horizontal) e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (!d.horizontal) return;
    // Resist at the ends.
    const edge = (at === 0 && x > 0) || (at === COUNT - 1 && x < 0);
    setDx(edge ? x / 3 : x);
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || !d.horizontal) return;
    const x = e.clientX - d.x;
    if (Math.abs(x) > Math.min(80, width.current * 0.18)) go(at + (x < 0 ? 1 : -1));
    setDx(0);
  };

  const last = at === SLIDES.length - 1;
  return (
    <div className={`ob${leaving ? ' leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Intro tour" ref={shell} tabIndex={-1}>
      <div className="ob-top">
        <Brand size="sm" />
        {!last && (
          <button type="button" className="ob-skip" onClick={close}>
            Skip
          </button>
        )}
      </div>
      <div
        className={`ob-stage${dx ? ' dragging' : ''}${still ? ' still' : ''}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="ob-strip" style={{ transform: `translateX(calc(${-at * 100}% + ${dx}px))` }}>
          {SLIDES.map((s, i) => (
            <section key={s.id} className={`ob-slide${i === at ? ' on' : ''}`} aria-hidden={i !== at} aria-roledescription="slide" aria-label={`${i + 1} of ${SLIDES.length}`}>
              {!s.artBelow && <div className="ob-art">{s.art}</div>}
              {s.icon && (
                <span className={`ob-icon${s.where ? ' ob-where' : ''}`}>
                  <Icon name={s.icon} size={s.where ? 15 : 18} />
                  {s.where && <span>{s.where}</span>}
                </span>
              )}
              <h2 className="ob-title">{s.title}</h2>
              <p className="ob-text">{s.text}</p>
              {s.artBelow && <div className="ob-art below">{s.art}</div>}
              {s.nudge && (
                <button type="button" className="ob-nudge" onClick={() => go(i + 1)} tabIndex={i === at ? 0 : -1}>
                  {s.nudge}
                  <Icon name="chevronRight" size={16} />
                </button>
              )}
              {s.hint && <p className="ob-hint">{s.hint}</p>}
            </section>
          ))}
        </div>
      </div>
      <div className="ob-foot">
        <button type="button" className="btn ghost ob-back" onClick={() => go(at - 1)} style={{ visibility: at ? 'visible' : 'hidden' }}>
          Back
        </button>
        <div className="ob-dots" role="tablist" aria-label="Slides">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === at}
              aria-label={`${s.title}, slide ${i + 1}`}
              className={i === at ? 'on' : ''}
              onClick={() => go(i)}
            />
          ))}
        </div>
        {last ? (
          <button type="button" className="btn primary ob-next" onClick={close}>
            Let’s go
          </button>
        ) : (
          <button type="button" className="btn primary ob-next" onClick={() => go(at + 1)}>
            Next
          </button>
        )}
      </div>
    </div>
  );
}
