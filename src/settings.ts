import { useApi } from './api';
import { ICON_CHOICES, type IconName } from './components/Icon';
import type { Place } from './lib/weather';

export type HeaderFont = 'quicksand' | 'montserrat' | 'nunito' | 'manrope' | 'inter' | 'dmsans' | 'figtree' | 'outfit';

export type BodyFont = 'inter' | 'dmsans' | 'figtree' | 'outfit' | 'system' | 'serif';

export type Settings = {
  accent: string;
  theme: 'system' | 'light' | 'dark';
  headerFont: HeaderFont;
  bodyFont: BodyFont;
  listIcons: Record<string, string>;
  dailyTemplate: string;
  weatherUnit: 'F' | 'C';
  weatherLocation: Place | null;
  todayModules: { id: string; on: boolean }[];
  captureToken: string;
  vault: { configured: boolean; repo: string | null; lastSync: string | null; lastError: string | null; dirty: boolean };
};

/** Header fonts: thin caps for titles, a slightly heavier weight for small section labels. */
export const FONTS: Record<HeaderFont, { label: string; family: string; title: number; small: number }> = {
  quicksand: { label: 'Quicksand', family: "'Quicksand'", title: 300, small: 500 },
  montserrat: { label: 'Montserrat', family: "'Montserrat'", title: 300, small: 400 },
  nunito: { label: 'Nunito Sans', family: "'Nunito Sans'", title: 300, small: 500 },
  manrope: { label: 'Manrope', family: "'Manrope'", title: 300, small: 500 },
  inter: { label: 'Inter', family: "'Inter'", title: 300, small: 500 },
  dmsans: { label: 'DM Sans', family: "'DM Sans'", title: 300, small: 500 },
  figtree: { label: 'Figtree', family: "'Figtree'", title: 300, small: 500 },
  outfit: { label: 'Outfit', family: "'Outfit'", title: 300, small: 500 },
};

export function applyFont(font: HeaderFont) {
  const f = FONTS[font] ?? FONTS.quicksand;
  const root = document.documentElement.style;
  root.setProperty('--display', `${f.family}, 'Avenir Next', 'Segoe UI', system-ui, sans-serif`);
  root.setProperty('--display-title-weight', String(f.title));
  root.setProperty('--display-small-weight', String(f.small));
}

/** Body fonts: everything you read and type, notes included. */
export const BODY_FONTS: Record<BodyFont, { label: string; family: string }> = {
  inter: { label: 'Inter', family: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif" },
  dmsans: { label: 'DM Sans', family: "'DM Sans', -apple-system, system-ui, sans-serif" },
  figtree: { label: 'Figtree', family: "'Figtree', -apple-system, system-ui, sans-serif" },
  outfit: { label: 'Outfit', family: "'Outfit', -apple-system, system-ui, sans-serif" },
  system: { label: 'System', family: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, system-ui, sans-serif" },
  serif: { label: 'Source Serif', family: "'Source Serif 4', 'Iowan Old Style', Georgia, serif" },
};

export function applyBodyFont(font: BodyFont) {
  const f = BODY_FONTS[font] ?? BODY_FONTS.inter;
  document.documentElement.style.setProperty('--body', f.family);
}

const LIST_ICON_DEFAULT: Record<string, IconName> = {
  watch: 'tv',
  read: 'book',
  listen: 'headphones',
  play: 'guitar',
  games: 'gamepad',
  groceries: 'cart',
};

const valid = (n: string | undefined): n is IconName => !!n && (ICON_CHOICES as string[]).includes(n);

/** Sections of the Today screen, in their default order. */
export const TODAY_MODULES = {
  schedule: 'Schedule',
  tasks: 'Today’s tasks',
  waiting: 'Waiting',
  done: 'Done today',
  daily: 'Daily note',
  habits: 'Habits',
  notes: 'Recent notes',
  recap: 'This week',
  people: 'Birthdays and people',
  hobbies: 'Hobbies',
  catchup: 'Catch up',
  upcoming: 'Coming up',
} as const;
export type TodayModule = keyof typeof TODAY_MODULES;
/** Optional widgets from around the app. They start switched off. */
export const TODAY_WIDGETS: TodayModule[] = ['notes', 'recap', 'people', 'hobbies', 'catchup', 'upcoming'];
export type TodaySlot = { id: TodayModule; on: boolean };

/** The saved order and switches, plus any module added since at the end: built-in sections on, widgets off. */
export function todayLayout(saved?: { id: string; on: boolean }[]): TodaySlot[] {
  const known = (saved ?? []).filter((m): m is TodaySlot => m.id in TODAY_MODULES);
  const seen = new Set(known.map((m) => m.id));
  return [...known, ...(Object.keys(TODAY_MODULES) as TodayModule[]).filter((id) => !seen.has(id)).map((id) => ({ id, on: !TODAY_WIDGETS.includes(id) }))];
}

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
