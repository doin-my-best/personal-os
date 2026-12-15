import { taskOptions as taskOptionsOf } from './lib/taskOptions';
import { fmtMinutes } from './lib/clock';
import { useApi } from './api';
import { ICON_CHOICES, type IconName } from './components/Icon';
import type { Place } from './lib/weather';
import type { FeatureId } from './features/registry';

export type HeaderFont =
  | 'quicksand'
  | 'montserrat'
  | 'nunito'
  | 'manrope'
  | 'inter'
  | 'dmsans'
  | 'figtree'
  | 'outfit'
  | 'rajdhani'
  | 'techmono'
  | 'jost'
  | 'cinzel'
  | 'michroma'
  | 'cinzeldeco'
  | 'cormorant'
  | 'pressstart'
  | 'pixelify'
  | 'metamorphous'
  | 'dotgothic'
  | 'archivoblack'
  | 'stencil';

export type IntroMode = 'daily' | 'always' | 'off';

export type DotStyle =
  | 'classic'
  | 'star'
  | 'sun'
  | 'heart'
  | 'plane'
  // Figures: little animated people (src/features/looks/figures.tsx)
  | 'walk' | 'jog' | 'parkour' | 'wheelchair' | 'skate' | 'swim' | 'surf' | 'dog' | 'together' | 'hover' | 'moto' | 'stroller' | 'astro' | 'rain';
export type FinishStyle = 'pop' | 'confetti' | 'ripple' | 'bloom' | 'sparkle' | 'stamp' | 'wave' | 'firework';
export type RecapLook = 'classic' | 'polaroid' | 'neon';

export type BodyFont = 'inter' | 'dmsans' | 'figtree' | 'outfit' | 'system' | 'serif' | 'rajdhani' | 'techmono' | 'jost' | 'dotgothic' | 'zillaslab';

export type Settings = {
  accent: string;
  theme: 'system' | 'light' | 'dark';
  headerFont: HeaderFont;
  bodyFont: BodyFont;
  /** When the opening animation plays: the first open of each day, every open, or never. */
  introMode?: IntroMode;
  /** The day line's look as today's plan gets done: a style id, or 'none' for a plain line. */
  timelineStyle?: string;
  /** 'off' freezes the style (no animation). */
  timelineMotion?: 'on' | 'off';
  /** When the day line starts and ends, as HH:MM on the half hour (the end can be 24:00, midnight). */
  dayStart?: string;
  dayEnd?: string;
  listIcons: Record<string, string>;
  dailyTemplate: string;
  weatherUnit: 'F' | 'C';
  windUnit: 'mph' | 'kmh';
  /** 12 hour ("3:30 PM") or 24 hour ("15:30"), everywhere a time shows. */
  clock?: '12' | '24';
  /** How dates are written: Dec 18, 12/18, 18/12, or 2026-12-18. */
  dateFormat?: 'short' | 'us' | 'eu' | 'iso';
  /** Your time zone, by name (America/Chicago): when your day turns over, reminders, and recaps. */
  tz?: string;
  /** What to call you, if you've shared it. */
  name?: string | null;
  /** The app owner's account (the first one). */
  isOwner?: boolean;
  /** The day the account began (YYYY-MM-DD, in its own time zone). */
  since?: string | null;
  /** The countdown and count-up tiles: a name and a date each. */
  counters?: Partial<Record<'countdown' | 'countup', Counter>>;
  /** Daybreak, the morning plan: which day it last ran, how it ended, and the tasks you picked for that day. */
  daybreak?: { date: string; state: 'done' | 'skipped'; picks: string[] };
  weatherLocation: Place | null;
  todayModules: { id: string; on: boolean; size?: ModuleSize | '4x'; w?: TileWidth }[];
  /** Optional features that are on (a feature not listed is on). */
  features?: Partial<Record<FeatureId, boolean>>;
  /** The icon buttons in the Shortcuts tile, in order. */
  shortcuts?: ShortcutId[];
  captureToken: string;
  /** The intro tour has been seen or skipped, so it won't open on its own again. */
  onboardingSeen?: boolean;
  noteTipsDismissed?: boolean;
  /** A whole look: page tones for light and dark, picked from the presets in features/looks/themes. */
  themePreset?: string;
  /** The shape of the now-dot on the day line. */
  dotStyle?: DotStyle;
  /** What checking something off looks like. */
  finishStyle?: FinishStyle;
  /** The theme maker's colors (used when the theme is "custom"). */
  customTheme?: { light: { bg: string; surface: string; text: string }; dark: { bg: string; surface: string; text: string } } | null;
  /** The Home Screen icon. */
  appIcon?: string;
  /** The three tabs after Today. */
  tabs?: import('./features/tabIds').TabId[] | null;
  /** How tasks behave (Settings › Organize › Tasks); the server fills in defaults. */
  taskOptions?: import('./lib/taskOptions').TaskOptions;
  tasks?: import('./lib/taskOptions').TaskOptions;
  /** How the weekly recap's cards are dressed. */
  recapLook?: RecapLook;
  /** Which optional details show for people in each area (by area id). An area not listed uses the defaults. */
  peopleFields?: Record<string, PersonFieldKey[]>;
  vault: { configured: boolean; available?: boolean; repo: string | null; lastSync: string | null; lastError: string | null; dirty: boolean };
};

/**
 * Header fonts: thin caps for titles, a slightly heavier weight for small section labels. `scale` shrinks page
 * titles for very wide faces so they still fit a phone. `fit` does the same for every other place the heading
 * font shows (labels, card names, eyebrows, numbers): it's the face's width next to Quicksand's, measured on
 * spaced capitals, and only the noticeably wide faces carry one.
 */
export const FONTS: Record<HeaderFont, { label: string; family: string; title: number; small: number; scale?: number; fit?: number }> = {
  quicksand: { label: 'Quicksand', family: "'Quicksand'", title: 300, small: 500 },
  montserrat: { label: 'Montserrat', family: "'Montserrat'", title: 300, small: 400 },
  nunito: { label: 'Nunito Sans', family: "'Nunito Sans'", title: 300, small: 500 },
  manrope: { label: 'Manrope', family: "'Manrope'", title: 300, small: 500 },
  inter: { label: 'Inter', family: "'Inter'", title: 300, small: 500 },
  dmsans: { label: 'DM Sans', family: "'DM Sans'", title: 300, small: 500 },
  figtree: { label: 'Figtree', family: "'Figtree'", title: 300, small: 500 },
  outfit: { label: 'Outfit', family: "'Outfit'", title: 300, small: 500 },
  rajdhani: { label: 'Rajdhani', family: "'Rajdhani'", title: 500, small: 600, scale: 1.05 },
  techmono: { label: 'Share Tech Mono', family: "'Share Tech Mono', ui-monospace", title: 400, small: 400, scale: 0.82 },
  jost: { label: 'Jost', family: "'Jost'", title: 300, small: 500 },
  cinzel: { label: 'Cinzel', family: "'Cinzel', Georgia", title: 400, small: 600, scale: 0.86 },
  michroma: { label: 'Michroma', family: "'Michroma'", title: 400, small: 400, scale: 0.66, fit: 0.72 },
  cinzeldeco: { label: 'Cinzel Decorative', family: "'Cinzel Decorative', Georgia", title: 400, small: 700, scale: 0.8 },
  cormorant: { label: 'Cormorant Garamond', family: "'Cormorant Garamond', Georgia", title: 500, small: 600, scale: 1.05 },
  pressstart: { label: 'Press Start 2P', family: "'Press Start 2P', ui-monospace", title: 400, small: 400, scale: 0.5, fit: 0.64 },
  pixelify: { label: 'Pixelify Sans', family: "'Pixelify Sans'", title: 500, small: 600, scale: 0.9 },
  metamorphous: { label: 'Metamorphous', family: "'Metamorphous', Georgia", title: 400, small: 400, scale: 0.86, fit: 0.87 },
  dotgothic: { label: 'DotGothic16', family: "'DotGothic16', ui-monospace", title: 400, small: 400, scale: 0.9 },
  archivoblack: { label: 'Archivo Black', family: "'Archivo Black', 'Helvetica Neue', Arial", title: 400, small: 400, scale: 0.8, fit: 0.87 },
  stencil: { label: 'Big Shoulders Stencil', family: "'Big Shoulders Stencil Display', 'Arial Narrow', Impact", title: 800, small: 700, scale: 1.12 },
};

export function applyFont(font: HeaderFont) {
  const f = FONTS[font] ?? FONTS.quicksand;
  const root = document.documentElement.style;
  root.setProperty('--display', `${f.family}, 'Avenir Next', 'Segoe UI', system-ui, sans-serif`);
  root.setProperty('--display-title-weight', String(f.title));
  root.setProperty('--display-small-weight', String(f.small));
  root.setProperty('--display-scale', String(f.scale ?? 1));
  root.setProperty('--display-fit', String(f.fit ?? 1));
}

/** Body fonts: everything you read and type, notes included. */
export const BODY_FONTS: Record<BodyFont, { label: string; family: string }> = {
  inter: { label: 'Inter', family: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" },
  dmsans: { label: 'DM Sans', family: "'DM Sans', -apple-system, system-ui, sans-serif" },
  figtree: { label: 'Figtree', family: "'Figtree', -apple-system, system-ui, sans-serif" },
  outfit: { label: 'Outfit', family: "'Outfit', -apple-system, system-ui, sans-serif" },
  system: { label: 'System', family: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, system-ui, sans-serif" },
  serif: { label: 'Source Serif', family: "'Source Serif 4', 'Iowan Old Style', Georgia, serif" },
  rajdhani: { label: 'Rajdhani', family: "'Rajdhani', -apple-system, system-ui, sans-serif" },
  techmono: { label: 'Share Tech Mono', family: "'Share Tech Mono', ui-monospace, Menlo, monospace" },
  jost: { label: 'Jost', family: "'Jost', -apple-system, system-ui, sans-serif" },
  dotgothic: { label: 'DotGothic16', family: "'DotGothic16', ui-monospace, Menlo, monospace" },
  zillaslab: { label: 'Zilla Slab', family: "'Zilla Slab', Rockwell, Georgia, serif" },
};

export function applyBodyFont(font: BodyFont) {
  const f = BODY_FONTS[font] ?? BODY_FONTS.inter;
  document.documentElement.style.setProperty('--body', f.family);
}

const LIST_ICON_DEFAULT: Record<string, IconName> = {
  watch: 'tv',
  read: 'book',
  listen: 'headphones',
  play: 'gamepad',
  games: 'gamepad',
  groceries: 'cart',
};

const valid = (n: string | undefined): n is IconName => !!n && (ICON_CHOICES as string[]).includes(n);

/** Sections of the Today screen, in their default order. */
export const TODAY_MODULES = {
  weather: 'Weather',
  schedule: 'Schedule',
  tasks: 'Today’s tasks',
  done: 'Done today',
  daily: 'Daily note',
  habits: 'Habits',
  notes: 'Recent notes',
  recap: 'This week',
  people: 'Birthdays and people',
  hobbies: 'Hobbies',
  catchup: 'Catch up',
  upcoming: 'Coming up',
  keepintouch: 'Keep in touch',
  shortcuts: 'Shortcuts',
  countdown: 'Countdown',
  countup: 'Count up',
} as const;
export type TodayModule = keyof typeof TODAY_MODULES;
/** Optional widgets from around the app. They start switched off. */
export const TODAY_WIDGETS: TodayModule[] = ['notes', 'recap', 'people', 'hobbies', 'catchup', 'upcoming', 'keepintouch', 'shortcuts', 'countdown', 'countup'];

/** Today is a two-column grid: a tile is half or full width. */
export type TileWidth = 'half' | 'full';
/** Each module's width when it hasn't been set, and whether it can be the other one. */
export const TILE_WIDTH: Record<TodayModule, { w: TileWidth; fixed?: boolean }> = {
  weather: { w: 'half' },
  // The day's events read best across the row; a half tile squeezes them.
  schedule: { w: 'full', fixed: true },
  tasks: { w: 'full', fixed: true },
  done: { w: 'full' },
  daily: { w: 'full' },
  habits: { w: 'full' },
  notes: { w: 'half' },
  recap: { w: 'half' },
  people: { w: 'half' },
  hobbies: { w: 'half' },
  catchup: { w: 'half' },
  upcoming: { w: 'half' },
  keepintouch: { w: 'half' },
  // One row across the page; one to four shortcuts share it equally.
  shortcuts: { w: 'full', fixed: true },
  countdown: { w: 'half' },
  countup: { w: 'half' },
};
export const widthOf = (slot: { id: TodayModule; w?: TileWidth }): TileWidth =>
  TILE_WIDTH[slot.id].fixed ? TILE_WIDTH[slot.id].w : (slot.w ?? TILE_WIDTH[slot.id].w);

/** A counter tile: its name and day; a countdown also remembers the day you set it, to shade the days gone by. */
export type Counter = { label: string; date: string; from?: string };

/** The little icon-only buttons a Shortcuts tile can hold. */
export const SHORTCUTS = {
  search: 'Search',
  newnote: 'New note',
  groceries: 'Groceries',
  breather: 'Breather',
  recap: 'Recap',
  collection: 'Collection',
  catchup: 'Catch up',
  weather: 'Weather',
  people: 'People',
  hobbies: 'Hobbies',
  habits: 'Habits',
} as const;
export type ShortcutId = keyof typeof SHORTCUTS;

/** How tall a module is: 1x is a short strip, 2x adds detail. (The full picture lives on its own page.) */
export type ModuleSize = '1x' | '2x';
export const MODULE_SIZES: ModuleSize[] = ['1x', '2x'];
/** A size as saved; 4x was retired, so it reads as 2x. */
const asSize = (s?: string): ModuleSize | undefined => (s === '4x' ? '2x' : s === '1x' || s === '2x' ? s : undefined);
/** Modules that come in sizes, and the size each starts at. Others are one size, for now. */
export const SIZED_MODULES: Partial<Record<TodayModule, ModuleSize>> = { weather: '1x' };

export type TodaySlot = { id: TodayModule; on: boolean; size?: ModuleSize; w?: TileWidth };

/**
 * The saved order and switches, plus any module added since: built-in sections on (at the end), widgets off.
 * Weather moved out of the header into its own module, so a saved layout without it gets it at the top, on.
 */
export function todayLayout(saved?: { id: string; on: boolean; size?: string; w?: string }[]): TodaySlot[] {
  const known = (saved ?? [])
    .filter((m) => m.id in TODAY_MODULES)
    .map((m) => ({ ...m, size: asSize(m.size), w: m.w === 'half' || m.w === 'full' ? m.w : undefined }) as TodaySlot);
  const seen = new Set(known.map((m) => m.id));
  const added = (Object.keys(TODAY_MODULES) as TodayModule[]).filter((id) => !seen.has(id));
  const fresh = (id: TodayModule): TodaySlot => ({ id, on: !TODAY_WIDGETS.includes(id), ...(SIZED_MODULES[id] ? { size: SIZED_MODULES[id] } : {}) });
  const first = added.includes('weather') ? [fresh('weather')] : [];
  const sized = known.map((m) => (SIZED_MODULES[m.id] ? { ...m, size: m.size ?? SIZED_MODULES[m.id] } : m));
  return [...first, ...sized, ...added.filter((id) => id !== 'weather').map(fresh)];
}

/** A module's size in a layout (its default if it has sizes and none is saved). */
export const sizeOf = (layout: TodaySlot[], id: TodayModule): ModuleSize => layout.find((m) => m.id === id)?.size ?? SIZED_MODULES[id] ?? '1x';

export function useSettings() {
  return useApi<Settings>('/api/settings');
}

export function useIcons() {
  const { data } = useSettings();
  return {
    list: (l: { id: string; name: string }): IconName => {
      const n = data?.listIcons?.[l.id];
      return valid(n) ? n : (LIST_ICON_DEFAULT[l.name.toLowerCase()] ?? 'list');
    },
  };
}

/* ---------- The span of the day line ---------- */

export const DEFAULT_DAY = { start: '06:00', end: '24:00' };

/** Minutes after midnight for an HH:MM time. */
export const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Every half hour from 00:00 to 24:00, for the pickers. */
export const HALF_HOURS = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** "6:00 AM", "Midnight", "Noon". */
export function spanLabel(t: string) {
  const m = minutesOf(t);
  if (m === 0 || m === 1440) return 'Midnight';
  if (m === 720) return 'Noon';
  return fmtMinutes(m, { full: true });
}

/** The saved span from this device, so the line is right on the very first paint. */
export function cachedDaySpan(): { start: string; end: string } {
  try {
    const v = JSON.parse(localStorage.getItem('pos-day') ?? 'null');
    if (v && typeof v.start === 'string' && typeof v.end === 'string') return v;
  } catch {}
  return DEFAULT_DAY;
}

/** The day line's span: the saved setting once it loads, this device's copy until then. */
export function useDaySpan() {
  const { data } = useSettings();
  const span = data ? { start: data.dayStart ?? DEFAULT_DAY.start, end: data.dayEnd ?? DEFAULT_DAY.end } : cachedDaySpan();
  if (data) {
    try {
      localStorage.setItem('pos-day', JSON.stringify(span));
    } catch {}
  }
  return { start: minutesOf(span.start), end: minutesOf(span.end), raw: span };
}

/** Where a moment falls on the line, 0 at the day's start and 1 at its end. */
export function dayFraction(d: Date, start: number, end: number) {
  const minutes = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  return Math.min(1, Math.max(0, (minutes - start) / Math.max(1, end - start)));
}

/* ---------- People details ---------- */

/** The optional details a person can have, in the order they show. Which ones show is chosen per area. */
export const PERSON_FIELDS = [
  { key: 'email', label: 'Email', type: 'email', placeholder: 'name@example.com' },
  { key: 'phone', label: 'Phone', type: 'tel', placeholder: '(555) 123-4567' },
  { key: 'title', label: 'Title', type: 'text', placeholder: 'Project manager' },
  { key: 'organization', label: 'Organization', type: 'text', placeholder: 'Where they work' },
  { key: 'address', label: 'Address', type: 'text', placeholder: '12 Elm Street, Springfield' },
  { key: 'nickname', label: 'Nickname', type: 'text', placeholder: 'What you call them' },
  { key: 'pronouns', label: 'Pronouns', type: 'text', placeholder: 'she/her' },
  { key: 'howMet', label: 'How you met', type: 'text', placeholder: 'College roommates' },
  { key: 'website', label: 'Website or social', type: 'url', placeholder: 'https://' },
  { key: 'partner', label: 'Partner', type: 'text', placeholder: 'Their name' },
  { key: 'kids', label: 'Kids', type: 'text', placeholder: 'Names, ages' },
  { key: 'dates', label: 'Important dates', type: 'dates', placeholder: '' },
] as const;
export type PersonFieldKey = (typeof PERSON_FIELDS)[number]['key'];
/** On for an area until you change it. */
export const DEFAULT_PERSON_FIELDS: PersonFieldKey[] = ['email', 'phone'];
export const fieldsForArea = (area: string | null | undefined, saved: Settings['peopleFields']): PersonFieldKey[] => (area && saved?.[area]) || DEFAULT_PERSON_FIELDS;

/** How tasks behave, with defaults until settings arrive. */
export function useTaskOptions() {
  const { data } = useSettings();
  return taskOptionsOf(data?.taskOptions);
}
