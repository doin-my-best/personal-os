import { type CSSProperties, type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useAct } from '../../api';
import { AREA_COLORS } from '../../areas';
import { Brand } from '../../components/Brand';
import { Icon, type IconName } from '../../components/Icon';
import { useSettings } from '../../settings';
import { introPlaying } from '../intro/Intro';
import { StyleBox } from '../timeline/TimelineLayer';
import { comet } from '../timeline/styles/Comet';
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

type Slide = { id: string; title: string; text: ReactNode; art: ReactNode; icon?: IconName; hint?: string; /** Words first, picture under them. */ artBelow?: boolean };

const MIX: AreaShare[] = [
  { id: 'a', color: C[0], share: 0.5 },
  { id: 'b', color: C[2], share: 0.3 },
  { id: 'c', color: C[4], share: 0.2 },
];

/** One day line, drawn with the real Comet style: the dot is the time, the trail is what you've done. */
function DayLine({ at, progress, label, done, still }: { at: number; progress: number; label: string; done: string; still: boolean }) {
  return (
    <div className="ob-day">
      <span className="ob-day-when">{label}</span>
      <span className="ob-day-stage">
        <span className="tl-tile-track">
          <span className="tl-tile-fill" style={{ width: `${at * 100}%` }} />
          <StyleBox style={comet} nowAt={at} progress={progress} mix={MIX} still={still} />
          <span className="tl-tile-dot" style={{ left: `${at * 100}%` }} />
        </span>
      </span>
      <span className="ob-day-done">{done}</span>
    </div>
  );
}

/** The same day at three points: as it goes on and more gets done, the trail grows. */
function DayArt({ still, end = false }: { still: boolean; end?: boolean }) {
  if (end) {
    return (
      <div className="ob-days" aria-hidden="true">
        <DayLine at={0.9} progress={0.8} label="Tonight" done="11 done" still={still} />
      </div>
    );
  }
  return (
    <div className="ob-days" aria-hidden="true">
      <DayLine at={0.3} progress={0.2} label="9 AM" done="2 done" still={still} />
      <DayLine at={0.58} progress={0.55} label="1 PM" done="5 done" still={still} />
      <DayLine at={0.86} progress={0.9} label="6 PM" done="9 done" still={still} />
    </div>
  );
}

function TodayArt() {
  const rows: [string, boolean, string][] = [
    ['Call the dentist', true, C[0]],
    ['Draft the newsletter', true, C[2]],
    ['Pick up dry cleaning', false, C[4]],
  ];
  return (
    <div className="ob-card ob-today" aria-hidden="true">
      {rows.map(([t, done, c]) => (
        <div key={t} className={`ob-row${done ? ' done' : ''}`}>
          <span className="ob-check" style={{ '--c': c } as CSSProperties}>
            {done && <Icon name="check" size={12} />}
          </span>
          <span className="ob-row-text">{t}</span>
        </div>
      ))}
      <div className="ob-habits">
        <Icon name="flame" size={14} />
        <span>Walk</span>
        <span>Read</span>
        <span>Water</span>
      </div>
    </div>
  );
}

function TasksArt() {
  const cards: [string, IconName, string][] = [
    ['Work', 'briefcase', C[0]],
    ['Home', 'house', C[2]],
    ['Health', 'pulse', C[4]],
    ['Family', 'heart', C[3]],
  ];
  return (
    <div className="ob-tasks" aria-hidden="true">
      <div className="ob-grid">
        {cards.map(([name, icon, c]) => (
          <div key={name} className={`ob-area${c ? '' : ' plain'}`} style={{ '--c': c || 'var(--text-2)' } as CSSProperties}>
            <Icon name={icon} size={16} />
            <span>{name}</span>
          </div>
        ))}
      </div>
      <CatchUpDeck />
    </div>
  );
}

/* A little Catch up deck: cards from earlier swipe off to Today, Later, and Nevermind, on a loop. */
const DECK: { title: string; area: string; color: string; when: string; go: 'today' | 'later' | 'never' }[] = [
  { title: 'Order the banner', area: 'Work', color: C[0], when: 'Planned for yesterday', go: 'today' },
  { title: 'Patch the guest room walls', area: 'Home', color: C[2], when: 'Planned for last Friday', go: 'later' },
  { title: 'Return the old router', area: 'Home', color: C[2], when: 'Planned about a week ago', go: 'never' },
];
const GO = {
  today: { x: 1, y: 0, r: 12, label: 'Today' },
  later: { x: 0, y: -1, r: 0, label: 'Later' },
  never: { x: -1, y: 0, r: -12, label: 'Nevermind' },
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
        <Icon name="chevronLeft" size={13} /> Nevermind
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
  { icon: 'clock', title: 'Nothing is ever overdue', line: 'Things wait for you, and catching up is gentle.' },
  { icon: 'download', title: 'Your data is yours', line: 'Export it to Markdown any time.' },
  { icon: 'lock', title: 'Private by default', line: 'Nothing is shared unless you share it.' },
  { icon: 'box', title: 'Only what you need', line: 'Turn features on when you want them, off when you don’t.' },
  { icon: 'heart', title: 'You don’t have to be perfect', line: 'Just do your best.' },
];

function ValuesArt() {
  return (
    <ul className="ob-values-list" aria-hidden="true">
      {VALUES.map((v) => (
        <li key={v.title}>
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

function MoreArt() {
  const items: [IconName, string][] = [
    ['notes', 'Notes'],
    ['people', 'People'],
    ['cloudSun', 'Weather'],
    ['hobbies', 'Hobbies'],
    ['sparkle', 'Recap'],
    ['leaf', 'Breather'],
  ];
  return (
    <div className="ob-more" aria-hidden="true">
      {items.map(([icon, label]) => (
        <div key={label} className="ob-tile">
          <Icon name={icon} size={18} />
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

const slides = (still: boolean): Slide[] => [
  {
    id: 'welcome',
    title: 'Welcome',
    text: (
      <>
        The line at the top of every page follows your day, and its trail grows with every task you finish, so <b>you can always see how much you’ve done.</b>
      </>
    ),
    art: <DayArt still={still} />,
  },
  {
    id: 'values',
    title: 'What we believe',
    text: <>A few promises this app will always keep.</>,
    art: <ValuesArt />,
    artBelow: true,
  },
  {
    id: 'today',
    icon: 'today',
    title: 'Today',
    text: <>Your tasks, events, habits, and a quick note for the day, all in one place, and every check-off adds to your trail.</>,
    art: <TodayArt />,
  },
  {
    id: 'tasks',
    icon: 'tasks',
    title: 'Tasks',
    text: <>Your tasks, organized by the areas in your life. Using Catch up to reorganize lagging tasks is a breeze.</>,
    art: <TasksArt />,
  },
  {
    id: 'calendar',
    icon: 'calendar',
    title: 'Calendar',
    text: <>Use natural language to add events. You know the drill.</>,
    art: <CalendarArt />,
  },
  {
    id: 'plus',
    icon: 'plus',
    title: 'The plus button',
    text: <>Tap it any time to add a task, event, note, or person.</>,
    art: <PlusArt />,
  },
  {
    id: 'more',
    icon: 'notes',
    title: 'Notes and more',
    text: <>Notes have their own tab. People, weather, habits, and a weekly recap are features you can turn on or off in Settings.</>,
    art: <MoreArt />,
  },
  {
    id: 'go',
    title: 'Doin’ your best',
    text: <>You won’t get to everything, and you don’t have to. Do what you can today, and let yourself see that it counted.</>,
    art: <DayArt still={still} end />,
    hint: 'You can find this tour again in Settings.',
  },
];

const COUNT = 8;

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

  // Once per account: when the settings say it hasn't been seen, after the opening animation.
  useEffect(() => {
    if (!settings || auto.current) return;
    if (settings.onboardingSeen) {
      try {
        localStorage.setItem(SEEN_KEY, '1');
      } catch {}
      return;
    }
    try {
      if (localStorage.getItem(SEEN_KEY)) return;
    } catch {}
    auto.current = true;
    const show = () => {
      setAt(0);
      setOpen(true);
    };
    if (!introPlaying()) {
      show();
      return;
    }
    const done = () => window.setTimeout(show, 150);
    window.addEventListener('dmb:intro-done', done, { once: true });
    return () => window.removeEventListener('dmb:intro-done', done);
  }, [settings]);

  // From More.
  useEffect(() => {
    const again = () => {
      setAt(0);
      setDx(0);
      setOpen(true);
    };
    window.addEventListener('dmb:onboarding', again);
    return () => window.removeEventListener('dmb:onboarding', again);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {}
    if (!settings?.onboardingSeen) void act({ path: '/api/settings', method: 'PATCH', body: { onboardingSeen: true } }).catch(() => {});
  }, [act, settings?.onboardingSeen]);

  const go = useCallback((n: number) => setAt(Math.max(0, Math.min(COUNT - 1, n))), []);

  useEffect(() => {
    if (!open) return;
    shell.current?.focus();
    const onKey = (e: KeyboardEvent) => {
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

  const still = reduced();
  const SLIDES = slides(still);
  const last = at === SLIDES.length - 1;
  return (
    <div className="ob" role="dialog" aria-modal="true" aria-label="Intro tour" ref={shell} tabIndex={-1}>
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
                <span className="ob-icon" aria-hidden="true">
                  <Icon name={s.icon} size={18} />
                </span>
              )}
              <h2 className="ob-title">{s.title}</h2>
              <p className="ob-text">{s.text}</p>
              {s.artBelow && <div className="ob-art below">{s.art}</div>}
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
