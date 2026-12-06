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
import './onboarding.css';

/*
 * The intro tour: a short deck that explains each part of the app. It opens on its own once per account,
 * after the opening animation, and again any time from More. Swipe, use the arrow keys, or tap Next and Back.
 */

const SEEN_KEY = 'pos-onboarded';
/** Open the tour from anywhere, e.g. the tile in More. */
export const playOnboarding = () => window.dispatchEvent(new Event('dmb:onboarding'));

const C = AREA_COLORS;

type Slide = { id: string; title: string; text: ReactNode; art: ReactNode; icon?: IconName; hint?: string };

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
    ['Groceries', 'cart', ''],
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
      <div className="ob-deck">
        <span className="ob-swipe">
          <Icon name="chevronLeft" size={14} /> Never mind
        </span>
        <span className="ob-swipe">
          <Icon name="arrowUp" size={14} /> Later
        </span>
        <span className="ob-swipe">
          Today <Icon name="chevronRight" size={14} />
        </span>
      </div>
    </div>
  );
}

function CalendarArt() {
  const dots: Record<number, string[]> = { 3: [C[0]], 6: [C[2], C[3]], 9: [C[0]], 12: [C[4]], 16: [C[2]], 19: [C[0], C[4]] };
  return (
    <div className="ob-card ob-cal" aria-hidden="true">
      <div className="ob-quick">
        <Icon name="plus" size={14} /> Lunch with Pat Friday at noon
      </div>
      <div className="ob-month">
        {Array.from({ length: 21 }, (_, i) => (
          <span key={i} className={i === 6 ? 'on' : ''}>
            {i + 1}
            <em>
              {(dots[i] ?? []).map((c, k) => (
                <i key={k} style={{ background: c }} />
              ))}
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
    text: <>Your list, sorted into cards, and anything you didn’t get to waits in Catch up, one swipe from today, later, or never mind.</>,
    art: <TasksArt />,
  },
  {
    id: 'calendar',
    icon: 'calendar',
    title: 'Calendar',
    text: <>Type an event the way you’d say it, and each dot on the month is something you’ve got going on.</>,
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
    icon: 'moreCircle',
    title: 'More',
    text: <>Notes, people, weather, and a weekly recap of everything you got done.</>,
    art: <MoreArt />,
  },
  {
    id: 'go',
    title: 'Doin’ your best',
    text: <>You won’t get to everything, and you don’t have to. Do what you can today, and let yourself see that it counted.</>,
    art: <DayArt still={still} end />,
    hint: 'You can find this tour again in More.',
  },
];

const COUNT = 7;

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
              <div className="ob-art">{s.art}</div>
              {s.icon && (
                <span className="ob-icon" aria-hidden="true">
                  <Icon name={s.icon} size={18} />
                </span>
              )}
              <h2 className="ob-title">{s.title}</h2>
              <p className="ob-text">{s.text}</p>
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
