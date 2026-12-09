import { type CSSProperties, type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useAct } from '../../api';
import { AREA_COLORS } from '../../areas';
import { Brand } from '../../components/Brand';
import { Icon, type IconName } from '../../components/Icon';
import { useSettings } from '../../settings';
import { introPlaying } from '../intro/Intro';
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

/** The same day at three points: as it goes on and more gets done, the trail grows. */
function DayArt({ still, end = false }: { still: boolean; end?: boolean }) {
  if (end) return <WholeDay still={still} />;
  return <ClearPath still={still} />;
}

/**
 * A day line that runs on its own: the trail is drawn once and then only moved and stretched, so the phone
 * can animate it smoothly instead of redrawing it every frame. `drive` runs each frame with the day's
 * progress (0 to 1) and the line's parts, and sets what changes directly.
 */
type LineParts = { box: HTMLDivElement; when: HTMLElement; done: HTMLElement; trackW: number };
function useDayRun(run: number, rest: number, still: boolean, drive: (e: number, parts: LineParts) => void) {
  const box = useRef<HTMLDivElement>(null);
  const driveRef = useRef(drive);
  driveRef.current = drive;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const track = el.querySelector<HTMLElement>('.tl-tile-track');
    const parts = (): LineParts => ({
      box: el,
      when: el.querySelector<HTMLElement>('.ob-day-when')!,
      done: el.querySelector<HTMLElement>('.ob-day-done')!,
      trackW: track?.clientWidth ?? 200,
    });
    if (still) {
      driveRef.current(1, parts());
      return;
    }
    let raf = 0;
    let t0 = performance.now();
    let p = parts();
    const ro = new ResizeObserver(() => (p = parts()));
    if (track) ro.observe(track);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Waits at the start until you reach the slide, so the day always begins when you arrive.
      if (!el.closest('.ob-slide')?.classList.contains('on')) {
        t0 = now;
        driveRef.current(0, p);
        return;
      }
      const t = Math.min(1, ((now - t0) % (run + rest)) / run);
      driveRef.current(t * t * (3 - 2 * t), p);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [run, rest, still]);
  return box;
}

/** Every area's color, for the trail. */
const MIX_ALL: AreaShare[] = C.slice(0, 6).map((color, i) => ({ id: `m${i}`, color, share: 1 / 6 }));

/** Sets text only when it changes. */
const say = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};
const partOfDay = (e: number) => (e < 0.33 ? 'Morning' : e < 0.66 ? 'Afternoon' : e < 0.97 ? 'Evening' : 'Tonight');

/** Positions the dot, fill, and trail for a day `at` (0 to 1) with the trail grown to `grown` (0 to 1). */
function placeLine({ box, trackW }: LineParts, at: number, grown: number) {
  box.style.setProperty('--at', at.toFixed(4));
  box.style.setProperty('--x', `${(trackW * at).toFixed(1)}px`);
  box.style.setProperty('--g', Math.max(0.001, grown).toFixed(4));
}

/** The line itself: fill, a trail drawn once at full size, and the dot. */
function MovingLine({ mix }: { mix: AreaShare[] }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const track = ref.current?.parentElement;
    if (!track) return;
    const measure = () => setRoom(Math.round(track.clientWidth * 0.55));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
  }, []);
  const View = comet.Component;
  return (
    <div className="ob-day">
      <span className="ob-day-when" />
      <span className="ob-day-stage">
        <span className="tl-tile-track">
          <span className="tl-tile-fill ob-mv-fill" />
          <span className="ob-mv-trail" ref={ref} style={{ '--room': `${room}px` } as CSSProperties}>
            {room > 0 && (
              <div className={`tl-box tl-${comet.id} still`} style={{ right: 0, width: room }}>
                <View progress={1} mix={mix} room={room} still />
              </div>
            )}
          </span>
          <span className="tl-tile-dot ob-mv-dot" />
        </span>
      </span>
      <span className="ob-day-done" />
    </div>
  );
}

/**
 * Welcome: a few to-dos wait along the day. As the dot reaches each one it checks off and settles into the
 * trail, and the count climbs. Then a pause, and the day starts again.
 */
const PATH: { title: string; at: number; color: string }[] = [
  { title: 'Dentist', at: 0.22, color: C[0] },
  { title: 'Groceries', at: 0.52, color: C[1] },
  { title: 'Walk', at: 0.82, color: C[2] },
];
function ClearPath({ still }: { still: boolean }) {
  const chips = useRef<(HTMLSpanElement | null)[]>([]);
  const box = useDayRun(7000, 2200, still, (e, parts) => {
    const at = 0.03 + 0.9 * e;
    let done = 0;
    let grown = 0;
    PATH.forEach((p, i) => {
      const k = Math.max(0, Math.min(1, (at - p.at) / 0.07));
      grown += k;
      if (at >= p.at) done++;
      const chip = chips.current[i];
      if (chip) {
        chip.style.setProperty('--k', k.toFixed(3));
        chip.classList.toggle('on', at >= p.at);
      }
    });
    placeLine(parts, at, grown / PATH.length);
    say(parts.when, partOfDay(e));
    say(parts.done, `${done} done`);
  });
  return (
    <div className="ob-days ob-clear" aria-hidden="true" ref={box}>
      <div className="ob-clear-row">
        <span />
        <span className="ob-clear-stage">
          {PATH.map((p, i) => (
            <span
              key={p.title}
              ref={(el) => {
                chips.current[i] = el;
              }}
              className={`ob-chip${i % 2 ? ' high' : ''}`}
              style={{ left: `${p.at * 100}%`, '--c': p.color, '--k': 0 } as CSSProperties}
            >
              <span className="ob-chip-pill">
                <i>
                  <Icon name="check" size={9} stroke={3} />
                </i>
                {p.title}
              </span>
              <span className="ob-chip-stem" />
            </span>
          ))}
        </span>
        <span />
      </div>
      <MovingLine mix={MIX_ALL} />
    </div>
  );
}

/**
 * The last slide: a whole day in a few seconds. The dot runs down the line, the trail grows in every color,
 * and the count climbs under a sky that goes from sun to moon, then it rests at the end of the day.
 */
const SKY_W = 240;
const SKY_H = 60;
const arc = (k: number) => ({ x: 20 + (SKY_W - 40) * k, y: SKY_H - 8 - Math.sin(Math.PI * k) * (SKY_H - 22) });
function WholeDay({ still }: { still: boolean }) {
  const sun = useRef<SVGGElement>(null);
  const moon = useRef<SVGGElement>(null);
  const box = useDayRun(6500, 2500, still, (e, parts) => {
    placeLine(parts, 0.04 + 0.86 * e, 0.15 + 0.85 * e);
    say(parts.when, partOfDay(e));
    say(parts.done, `${Math.round(11 * e)} done`);
    // The sun has the first 70% of the day, the moon the rest.
    const s = arc(Math.min(1, e / 0.7));
    const mk = Math.max(0, (e - 0.62) / 0.38);
    const m = arc(0.15 + mk * 0.45);
    sun.current?.setAttribute('transform', `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})`);
    sun.current?.setAttribute('opacity', (e < 0.7 ? 1 : Math.max(0, 1 - (e - 0.7) / 0.08)).toFixed(3));
    moon.current?.setAttribute('transform', `translate(${m.x.toFixed(1)} ${m.y.toFixed(1)})`);
    moon.current?.setAttribute('opacity', Math.min(1, mk * 3).toFixed(3));
  });
  return (
    <div className="ob-days ob-whole" aria-hidden="true" ref={box}>
      <svg className="ob-sky" viewBox={`0 0 ${SKY_W} ${SKY_H}`} width="100%" height={SKY_H}>
        <path d={`M20 ${SKY_H - 8} Q ${SKY_W / 2} ${-SKY_H + 30} ${SKY_W - 20} ${SKY_H - 8}`} fill="none" stroke="var(--line)" strokeDasharray="2 5" />
        <g ref={sun}>
          <circle r="13" fill="#f2b84b" opacity="0.18" />
          <circle r="7.5" fill="#f2b84b" />
        </g>
        <g ref={moon} opacity="0">
          <circle r="7.5" fill="var(--text-3)" />
          <circle r="7" cx="3.5" cy="-2.5" fill="var(--bg)" />
        </g>
      </svg>
      <MovingLine mix={MIX_ALL} />
    </div>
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

const slides = (still: boolean): Slide[] => [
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
    text: <>Tasks live in the areas of your life. When some slip by, swipe through them: today, later, or never mind. Nothing is ever overdue.</>,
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
  {
    id: 'go',
    title: 'Doin’ your best',
    text: <>You won’t get to everything, and you don’t have to. Do what you can today. That’s what counts.</>,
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
