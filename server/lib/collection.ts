import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { db as Db } from '../db/client.js';
import { areas, events, habitLogs, habits, notes, people, tasks } from '../db/schema.js';
import { appTz, todayIn } from './dates.js';
import { streakOf } from './habits.js';
import { notify } from './messages.js';
import { getSetting, setSetting } from './settings.js';

/**
 * The Collection: looks and badges you earn by showing up. You only ever gain: nothing is lost for a missed
 * day, and past work counts, so a returning account finds things already unlocked. State lives in one setting,
 * `collection`: when each item was unlocked, which ones you've already celebrated, and a few one-time flags
 * (like the first time Catch up was emptied) that the data alone can't show.
 */

export type Section = 'line' | 'theme' | 'accent' | 'dot' | 'finish' | 'play' | 'recap' | 'badge' | 'surprise' | 'icon';

/** What the rules can see: totals and firsts from your own data. */
export type Stats = {
  tasksDone: number;
  /** Distinct days with anything done. */
  daysActive: number;
  /** Most areas worked in on a single day. */
  maxAreasInDay: number;
  /** A 7-day stretch with something done on 5 or more of the days. */
  fiveOfSeven: boolean;
  /** Something got done after 7 or more days with nothing. */
  cameBack: boolean;
  /** The longest run on any habit, in scheduled days. */
  bestStreak: number;
  /** Any habit has hit its target at least once. */
  habitMet: boolean;
  notesWritten: number;
  eventsAdded: number;
  peopleAdded: number;
  recapOpened: boolean;
  catchupCleared: boolean;
  rainyDay: boolean;
  earlyBird: boolean;
  nightOwl: boolean;
  newYear: boolean;
  /** Most tasks done in one day. */
  bestDay: number;
  /** A day with something done in every area (with at least 3 areas). */
  allAreas: boolean;
};

type Progress = { current: number; target: number };
type Rule = (s: Stats) => { met: boolean; progress?: Progress };

export type Item = {
  id: string;
  section: Section;
  name: string;
  /** How to earn it, in a few friendly words. */
  hint: string;
  /** Free from the start. */
  free?: boolean;
  /** Hidden name and hint until found. */
  surprise?: boolean;
  /** Shown, but not earnable yet (app icons until the iPhone app). */
  placeholder?: boolean;
  rule?: Rule;
  /** For looks that a surprise unlocks: the surprise's id. */
  by?: string;
};

const count = (key: keyof Stats, target: number): Rule => (s) => {
  const current = Math.min(target, Number(s[key]));
  return { met: current >= target, progress: { current, target } };
};
const flag = (key: keyof Stats): Rule => (s) => ({ met: Boolean(s[key]) });
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const tasks_ = (n: number) => ({ hint: `Finish ${plural(n, 'task')}`, rule: count('tasksDone', n) });
const days_ = (n: number) => ({ hint: `Get something done on ${plural(n, 'different day')}`, rule: count('daysActive', n) });
const streak_ = (n: number) => ({ hint: `Keep a habit going ${n} days in a row`, rule: count('bestStreak', n) });

/** Everything there is to find. Ids are shared with the app (settings keys map onto them, see the client). */
export const CATALOG: Item[] = [
  // Day lines
  { id: 'line:none', section: 'line', name: 'Plain line', hint: '', free: true },
  { id: 'line:comet', section: 'line', name: 'Comet', hint: '', free: true },
  { id: 'line:garden', section: 'line', name: 'Garden', ...tasks_(5) },
  { id: 'line:fireflies', section: 'line', name: 'Fireflies', ...tasks_(25) },
  { id: 'line:bunting', section: 'line', name: 'Bunting', hint: 'Get something done 5 days in one week', rule: flag('fiveOfSeven') },
  { id: 'line:paperPlane', section: 'line', name: 'Paper plane', hint: 'Get things done in 3 areas in one day', rule: count('maxAreasInDay', 3) },
  { id: 'line:birds', section: 'line', name: 'Birds on a wire', ...tasks_(100) },
  { id: 'line:plasma', section: 'line', name: 'Plasma', ...tasks_(250) },
  { id: 'line:stardust', section: 'line', name: 'Stardust', ...tasks_(15) },
  { id: 'line:kite', section: 'line', name: 'Kite tail', ...days_(10) },
  { id: 'line:leaves', section: 'line', name: 'Leaves', ...tasks_(40) },
  { id: 'line:confetti', section: 'line', name: 'Confetti', hint: 'Finish 10 tasks in one day', rule: count('bestDay', 10) },

  // Themes
  { id: 'theme:paper', section: 'theme', name: 'Paper', hint: '', free: true },
  { id: 'theme:night', section: 'theme', name: 'Night', hint: 'Add your first event', rule: count('eventsAdded', 1) },
  { id: 'theme:sage', section: 'theme', name: 'Sage', hint: 'Write your first note', rule: count('notesWritten', 1) },
  { id: 'theme:dusk', section: 'theme', name: 'Dusk', hint: 'Open your first weekly recap', rule: flag('recapOpened') },
  { id: 'theme:ocean', section: 'theme', name: 'Ocean', ...tasks_(50) },
  { id: 'theme:moss', section: 'theme', name: 'Moss', ...streak_(7) },
  { id: 'theme:sunrise', section: 'theme', name: 'Sunrise', hint: 'A surprise unlocks this one', by: 'surprise:all-areas' },
  { id: 'theme:mono', section: 'theme', name: 'Mono', ...tasks_(500) },
  { id: 'theme:pastel', section: 'theme', name: 'Pastel Hotel', hint: 'Write 10 notes', rule: count('notesWritten', 10) },
  { id: 'theme:pocket', section: 'theme', name: 'Pocket Green', hint: 'Add 10 people', rule: count('peopleAdded', 10) },
  { id: 'theme:tracker', section: 'theme', name: 'Used Future', ...days_(20) },
  { id: 'theme:parchment', section: 'theme', name: 'Parchment & Dice', ...streak_(14) },
  { id: 'theme:campgold', section: 'theme', name: 'Camp Gold', ...streak_(21) },
  { id: 'theme:antigrav', section: 'theme', name: 'Anti-Grav', hint: 'Add 25 events', rule: count('eventsAdded', 25) },
  { id: 'theme:nightvision', section: 'theme', name: 'Night Vision', hint: 'Write 25 notes', rule: count('notesWritten', 25) },
  { id: 'theme:neon', section: 'theme', name: 'Neon Static', ...tasks_(300) },
  { id: 'theme:crystal', section: 'theme', name: 'Crystal Menu', ...days_(45) },
  { id: 'theme:systemgray', section: 'theme', name: 'System Gray', hint: 'Add 50 events', rule: count('eventsAdded', 50) },
  { id: 'theme:hellforge', section: 'theme', name: 'Hellforge', ...tasks_(750) },
  { id: 'theme:peony', section: 'theme', name: 'Peony', hint: 'Write 5 notes', rule: count('notesWritten', 5) },
  { id: 'theme:lilac', section: 'theme', name: 'Lilac Hour', ...streak_(10) },
  { id: 'theme:rosegold', section: 'theme', name: 'Rose Gold', ...days_(10) },
  { id: 'theme:shire', section: 'theme', name: 'Second Breakfast', ...days_(30) },
  { id: 'theme:spiral', section: 'theme', name: 'Downward Spiral', ...tasks_(200) },
  { id: 'theme:kida', section: 'theme', name: 'Kid A', hint: 'Write 15 notes', rule: count('notesWritten', 15) },
  { id: 'theme:hudson', section: 'theme', name: 'Talk to Me, Hudson!', ...tasks_(150) },

  // Colors
  { id: 'accent:#1F6F68', section: 'accent', name: 'Teal', hint: '', free: true },
  { id: 'accent:#3E5FCB', section: 'accent', name: 'Blue', hint: '', free: true },
  { id: 'accent:#1C1C1E', section: 'accent', name: 'Ink', hint: '', free: true },
  { id: 'accent:#B4532A', section: 'accent', name: 'Rust', ...tasks_(10) },
  { id: 'accent:#7A4FB5', section: 'accent', name: 'Violet', hint: 'Add someone to People', rule: count('peopleAdded', 1) },
  { id: 'accent:#2F7D32', section: 'accent', name: 'Green', hint: 'Hit a habit goal', rule: flag('habitMet') },
  { id: 'accent:#B8336A', section: 'accent', name: 'Rose', ...tasks_(150) },
  { id: 'accent:#C08A1E', section: 'accent', name: 'Gold', ...streak_(30) },
  {
    id: 'accent:custom',
    section: 'accent',
    name: 'Any color',
    hint: 'Unlock every other color',
    rule: () => ({ met: false }), // decided after the others, below
  },

  // Dots
  { id: 'dot:classic', section: 'dot', name: 'Classic', hint: '', free: true },
  { id: 'dot:heart', section: 'dot', name: 'Heart', ...days_(14) },
  { id: 'dot:plane', section: 'dot', name: 'Arrow', ...tasks_(75) },
  { id: 'dot:sun', section: 'dot', name: 'Sun', hint: 'A surprise unlocks this one', by: 'surprise:early-bird' },
  { id: 'dot:star', section: 'dot', name: 'Star', hint: 'A surprise unlocks this one', by: 'surprise:night-owl' },
  // Figures: little animated people in place of the dot
  { id: 'dot:walk', section: 'dot', name: 'Walking', hint: '', free: true },
  { id: 'dot:jog', section: 'dot', name: 'Jogging', ...tasks_(20) },
  { id: 'dot:dog', section: 'dot', name: 'Walking the dog', ...days_(3) },
  { id: 'dot:wheelchair', section: 'dot', name: 'Wheelchair', ...tasks_(35) },
  { id: 'dot:surf', section: 'dot', name: 'Surfing', ...streak_(5) },
  { id: 'dot:skate', section: 'dot', name: 'Skateboard', ...tasks_(60) },
  { id: 'dot:stroller', section: 'dot', name: 'Stroller', ...days_(15) },
  { id: 'dot:swim', section: 'dot', name: 'Swimming', ...streak_(10) },
  { id: 'dot:together', section: 'dot', name: 'Together', ...days_(25) },
  { id: 'dot:hover', section: 'dot', name: 'Hoverboard', ...tasks_(125) },
  { id: 'dot:moto', section: 'dot', name: 'Motorcycle', ...tasks_(175) },
  { id: 'dot:astro', section: 'dot', name: 'Astronaut', ...tasks_(1000) },
  { id: 'dot:parkour', section: 'dot', name: 'Parkour!', hint: 'A surprise unlocks this one', by: 'surprise:big-day' },
  { id: 'dot:rain', section: 'dot', name: 'Rainy day', hint: 'Open the app while it’s raining (add your town in Weather)', rule: flag('rainyDay') },

  // Finish moments
  { id: 'finish:pop', section: 'finish', name: 'Pop', hint: '', free: true },
  { id: 'finish:ripple', section: 'finish', name: 'Ripple', ...days_(7) },
  { id: 'finish:bloom', section: 'finish', name: 'Bloom', ...tasks_(200) },
  { id: 'finish:confetti', section: 'finish', name: 'Confetti', hint: 'A surprise unlocks this one', by: 'surprise:big-day' },

  // Breather
  { id: 'play:bubbles', section: 'play', name: 'Bubble wrap', hint: '', free: true },
  { id: 'play:spinner', section: 'play', name: 'Spinner', hint: '', free: true },
  { id: 'play:switches', section: 'play', name: 'Switches', hint: '', free: true },
  { id: 'play:breathe', section: 'play', name: 'Breathe', hint: '', free: true },
  { id: 'play:lights', section: 'play', name: 'Lights out', ...days_(2) },
  { id: 'play:ripples', section: 'play', name: 'Ripples', hint: 'Hit a habit goal', rule: flag('habitMet') },
  { id: 'play:tiles', section: 'play', name: 'Sliding tiles', ...tasks_(20) },
  { id: 'play:sand', section: 'play', name: 'Zen garden', ...days_(5) },
  { id: 'play:doodle', section: 'play', name: 'Doodle', hint: 'Write your first note', rule: count('notesWritten', 1) },
  { id: 'play:sort', section: 'play', name: 'Color sort', ...tasks_(60) },
  { id: 'play:popit', section: 'play', name: 'Pop it', hint: 'Clear out Catch up', rule: flag('catchupCleared') },
  { id: 'play:rain', section: 'play', name: 'Rain', ...days_(10) },

  // Recap looks
  { id: 'recap:classic', section: 'recap', name: 'Classic', hint: '', free: true },
  { id: 'recap:polaroid', section: 'recap', name: 'Polaroid', ...days_(30) },
  { id: 'recap:neon', section: 'recap', name: 'Neon', ...tasks_(400) },

  // Badges
  { id: 'badge:tasks-10', section: 'badge', name: '10 tasks', ...tasks_(10) },
  { id: 'badge:tasks-100', section: 'badge', name: '100 tasks', ...tasks_(100) },
  { id: 'badge:tasks-500', section: 'badge', name: '500 tasks', ...tasks_(500) },
  { id: 'badge:tasks-1000', section: 'badge', name: '1,000 tasks', ...tasks_(1000) },
  { id: 'badge:streak-7', section: 'badge', name: '7-day streak', ...streak_(7) },
  { id: 'badge:streak-30', section: 'badge', name: '30-day streak', ...streak_(30) },
  { id: 'badge:streak-100', section: 'badge', name: '100-day streak', ...streak_(100) },
  { id: 'badge:five-of-seven', section: 'badge', name: 'Five of seven', hint: 'Get something done 5 days in one week', rule: flag('fiveOfSeven') },
  { id: 'badge:catchup-clear', section: 'badge', name: 'All caught up', hint: 'Clear out Catch up', rule: flag('catchupCleared') },
  { id: 'badge:welcome-back', section: 'badge', name: 'Welcome back', hint: 'Come back after a week away and get something done', rule: flag('cameBack') },

  // Surprises
  { id: 'surprise:early-bird', section: 'surprise', name: 'Early bird', hint: 'Finished something before 7 AM', surprise: true, rule: flag('earlyBird') },
  { id: 'surprise:night-owl', section: 'surprise', name: 'Night owl', hint: 'Finished something after 11 PM', surprise: true, rule: flag('nightOwl') },
  { id: 'surprise:new-year', section: 'surprise', name: 'Fresh start', hint: 'Got something done on New Year’s Day', surprise: true, rule: flag('newYear') },
  { id: 'surprise:big-day', section: 'surprise', name: 'Big day', hint: 'Finished 15 tasks in one day', surprise: true, rule: count('bestDay', 15) },
  { id: 'surprise:all-areas', section: 'surprise', name: 'Full spread', hint: 'Got something done in every area in one day', surprise: true, rule: flag('allAreas') },

  // App icons
  { id: 'icon:classic', section: 'icon', name: 'Classic', hint: '', free: true },
  { id: 'icon:night', section: 'icon', name: 'Night', hint: 'Coming with the iPhone app', placeholder: true },
  { id: 'icon:gold', section: 'icon', name: 'Gold', hint: 'Coming with the iPhone app', placeholder: true },
];

export const BY_ID = new Map(CATALOG.map((i) => [i.id, i]));
const LOCKED_ACCENTS = CATALOG.filter((i) => i.section === 'accent' && !i.free && i.id !== 'accent:custom').map((i) => i.id);

export type CollectionState = {
  unlocked: Record<string, string>;
  seen: string[];
  /** One-time things the data can't show later, like the first time Catch up was emptied. */
  flags?: Record<string, string>;
  /** When the first check ran; until then, history-earned things arrive together. */
  started?: string;
};

export const FLAGS = ['catchupCleared', 'rainyDay'] as const;
export type FlagName = (typeof FLAGS)[number];

/* ---------- Reading your data ---------- */

const parts = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: appTz(),
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: 'numeric',
  hourCycle: 'h23',
});
/** The local date and hour of a moment, in the app's time zone. */
export function localOf(at: Date) {
  const p = Object.fromEntries(parts().formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

const dayNum = (d: string) => Math.round(Date.parse(`${d}T12:00:00Z`) / 86_400_000);

/** The pure part: done tasks (with local date, hour, and area) and a few counts in, stats out. */
export function statsFrom(input: {
  done: { date: string; hour: number; area: string | null }[];
  areaCount: number;
  bestStreak: number;
  habitMet: boolean;
  notesWritten: number;
  eventsAdded: number;
  peopleAdded: number;
  recapOpened: boolean;
  catchupCleared: boolean;
  rainyDay: boolean;
}): Stats {
  const byDay = new Map<string, { n: number; areas: Set<string> }>();
  for (const d of input.done) {
    const day = byDay.get(d.date) ?? { n: 0, areas: new Set<string>() };
    day.n++;
    if (d.area) day.areas.add(d.area);
    byDay.set(d.date, day);
  }
  const days = [...byDay.keys()].map(dayNum).sort((a, b) => a - b);
  let fiveOfSeven = false;
  for (let i = 0, j = 0; i < days.length; i++) {
    while (days[i] - days[j] > 6) j++;
    if (i - j + 1 >= 5) fiveOfSeven = true;
  }
  let cameBack = false;
  for (let i = 1; i < days.length; i++) if (days[i] - days[i - 1] >= 8) cameBack = true;
  const dayList = [...byDay.entries()];
  return {
    tasksDone: input.done.length,
    daysActive: byDay.size,
    maxAreasInDay: Math.max(0, ...dayList.map(([, d]) => d.areas.size)),
    fiveOfSeven,
    cameBack,
    bestStreak: input.bestStreak,
    habitMet: input.habitMet,
    notesWritten: input.notesWritten,
    eventsAdded: input.eventsAdded,
    peopleAdded: input.peopleAdded,
    recapOpened: input.recapOpened,
    catchupCleared: input.catchupCleared,
    rainyDay: input.rainyDay,
    earlyBird: input.done.some((d) => d.hour < 7),
    nightOwl: input.done.some((d) => d.hour >= 23),
    newYear: input.done.some((d) => d.date.endsWith('-01-01')),
    bestDay: Math.max(0, ...dayList.map(([, d]) => d.n)),
    allAreas: input.areaCount >= 3 && dayList.some(([, d]) => d.areas.size >= input.areaCount),
  };
}

async function loadStats(db: typeof Db, state: CollectionState): Promise<Stats> {
  const today = todayIn();
  const [doneRows, areaRows, habitRows, logRows, [noteCount], [eventCount], [peopleCount], recapSeen] = await Promise.all([
    db
      .select({ at: tasks.completedAt, area: tasks.area, parentId: tasks.parentId })
      .from(tasks)
      .where(and(eq(tasks.status, 'done'), isNotNull(tasks.completedAt))),
    db.select({ id: areas.id }).from(areas),
    db.select({ id: habits.id, target: habits.target, days: habits.days }).from(habits),
    db.select().from(habitLogs),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(notes)
      .where(sql`(${notes.kind} = 'note' and (${notes.title} <> '' or ${notes.body} <> '')) or (${notes.kind} = 'daily' and trim(${notes.body}) <> '')`),
    db.select({ n: sql<number>`count(*)::int` }).from(events),
    db.select({ n: sql<number>`count(*)::int` }).from(people),
    getSetting<string | null>('recapSeen', null),
  ]);
  // Steps take their area from their parent.
  const parentArea = new Map<string, string | null>();
  const parents = doneRows.filter((r) => r.parentId).map((r) => r.parentId!);
  if (parents.length) {
    const rows = await db.select({ id: tasks.id, area: tasks.area }).from(tasks).where(inArray(tasks.id, [...new Set(parents)]));
    for (const r of rows) parentArea.set(r.id, r.area);
  }
  const done = doneRows.map((r) => ({ ...localOf(r.at!), area: r.area ?? (r.parentId ? (parentArea.get(r.parentId) ?? null) : null) }));

  let bestStreak = 0;
  let habitMet = false;
  for (const h of habitRows) {
    const met = new Set(logRows.filter((l) => l.habitId === h.id && l.value >= h.target).map((l) => l.date));
    if (!met.size) continue;
    habitMet = true;
    const from = [...met].sort()[0];
    bestStreak = Math.max(bestStreak, streakOf(met, h.days, today, from).best);
  }
  return statsFrom({
    done,
    areaCount: areaRows.length,
    bestStreak,
    habitMet,
    notesWritten: noteCount?.n ?? 0,
    eventsAdded: eventCount?.n ?? 0,
    peopleAdded: peopleCount?.n ?? 0,
    recapOpened: !!recapSeen,
    catchupCleared: !!state.flags?.catchupCleared,
    rainyDay: !!state.flags?.rainyDay,
  });
}

/* ---------- Deciding what's earned ---------- */

/** Every earned id for these stats, including looks a found surprise brings with it. */
export function earnedFrom(s: Stats): Set<string> {
  const out = new Set<string>();
  for (const i of CATALOG) if (i.rule?.(s).met) out.add(i.id);
  for (const i of CATALOG) if (i.by && out.has(i.by)) out.add(i.id);
  if (LOCKED_ACCENTS.every((id) => out.has(id))) out.add('accent:custom');
  return out;
}

const SECTION_WORD: Record<Section, string> = {
  line: 'day line',
  theme: 'theme',
  accent: 'color',
  dot: 'dot',
  finish: 'finish moment',
  play: 'Breather',
  recap: 'recap look',
  badge: 'badge',
  surprise: 'surprise',
  icon: 'app icon',
};

/** The message for one new unlock. */
export function messageFor(i: Item) {
  if (i.section === 'surprise') return { title: `You found a surprise: ${i.name}`, body: `${i.hint}. Look what turned up in your Collection.` };
  if (i.section === 'badge') return { title: `New badge: ${i.name}`, body: 'Nicely done. It’s on your shelf in Collection.' };
  if (i.section === 'play') return { title: `Unlocked: ${i.name}`, body: 'A new Breather is ready whenever you need a minute.' };
  return { title: `Unlocked: ${i.name}`, body: `A new ${SECTION_WORD[i.section]} is yours. Take a look in your Collection.` };
}

export async function readState(): Promise<CollectionState | null> {
  return getSetting<CollectionState | null>('collection', null);
}

/**
 * Check what's been earned, keep anything new (with when), and leave a note in Messages for each. The first
 * time ever, history-earned things arrive together in one note and skip the celebration, rather than a flood.
 */
export async function evaluate(db: typeof Db, now = new Date()) {
  const prev = await readState();
  const first = !prev?.started;
  const state: CollectionState = prev ?? { unlocked: {}, seen: [], flags: {} };
  if (first) state.started = now.toISOString();
  const stats = await loadStats(db, state);
  const earned = earnedFrom(stats);
  const fresh = [...earned].filter((id) => !state.unlocked[id]);
  if (fresh.length || first) {
    const at = now.toISOString();
    for (const id of fresh) state.unlocked[id] = at;
    if (first) state.seen = [...new Set([...state.seen, ...fresh])];
    await setSetting('collection', state);
    if (first && fresh.length) {
      await notify(db, {
        kind: 'unlock',
        key: 'unlock:history',
        title: 'You’ve already earned a few things',
        body: `Your past work counts: ${plural(fresh.length, 'thing')} unlocked so far. Take a look in your Collection.`,
        link: '/collection',
      });
    } else {
      for (const id of fresh) {
        const item = BY_ID.get(id)!;
        await notify(db, { kind: 'unlock', key: `unlock:${id}`, link: '/collection', ...messageFor(item) });
      }
    }
  }
  return { state, stats };
}

/** The view the app gets: every item, with whether it's yours, progress toward it, and surprises kept secret. */
export function viewOf(state: CollectionState, stats: Stats) {
  const seen = new Set(state.seen);
  const items = CATALOG.map((i) => {
    const unlockedAt = i.free ? null : (state.unlocked[i.id] ?? null);
    const unlocked = !!i.free || !!unlockedAt;
    const hidden = i.surprise && !unlocked;
    const progress = !unlocked && !i.placeholder ? i.rule?.(stats).progress : undefined;
    return {
      id: i.id,
      section: i.section,
      name: hidden ? '? ? ?' : i.name,
      hint: hidden ? 'A surprise. It finds you.' : i.hint,
      free: !!i.free,
      surprise: !!i.surprise,
      placeholder: !!i.placeholder,
      unlocked,
      unlockedAt,
      progress: progress ?? null,
      /** Unlocked but not celebrated yet. */
      fresh: unlocked && !i.free && !seen.has(i.id),
    };
  });
  const countable = items.filter((i) => !i.placeholder);
  return { items, found: countable.filter((i) => i.unlocked).length, total: countable.length };
}

export async function markSeen(ids: string[]) {
  const state = (await readState()) ?? { unlocked: {}, seen: [], flags: {} };
  state.seen = [...new Set([...state.seen, ...ids.filter((id) => BY_ID.has(id))])];
  await setSetting('collection', state);
}

export async function setFlag(name: FlagName, now = new Date()) {
  const state = (await readState()) ?? { unlocked: {}, seen: [], flags: {} };
  if (state.flags?.[name]) return false;
  state.flags = { ...(state.flags ?? {}), [name]: now.toISOString() };
  await setSetting('collection', state);
  return true;
}
