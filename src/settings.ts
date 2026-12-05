import { type Area, useApi } from './api';
import { ICON_CHOICES, type IconName } from './components/Icon';
import type { ThemeId } from './themes';

export type HeaderFont = 'quicksand' | 'montserrat' | 'nunito' | 'manrope';

export type Settings = {
  accent: string;
  theme: 'system' | 'light' | 'dark';
  palette: ThemeId;
  accents: Partial<Record<ThemeId, string>>;
  headerFont: HeaderFont;
  areaIcons: Partial<Record<Area, string>>;
  listIcons: Record<string, string>;
  captureToken: string;
  vault: { configured: boolean; repo: string | null; lastSync: string | null; lastError: string | null; dirty: boolean };
};

/** Header fonts: thin caps for titles, a slightly heavier weight for small section labels. */
export const FONTS: Record<HeaderFont, { label: string; family: string; title: number; small: number }> = {
  quicksand: { label: 'Quicksand', family: "'Quicksand'", title: 300, small: 500 },
  montserrat: { label: 'Montserrat', family: "'Montserrat'", title: 300, small: 400 },
  nunito: { label: 'Nunito Sans', family: "'Nunito Sans'", title: 300, small: 500 },
  manrope: { label: 'Manrope', family: "'Manrope'", title: 300, small: 500 },
};

export function applyFont(font: HeaderFont) {
  const f = FONTS[font] ?? FONTS.quicksand;
  const root = document.documentElement.style;
  root.setProperty('--display', `${f.family}, 'Avenir Next', 'Segoe UI', system-ui, sans-serif`);
  root.setProperty('--display-title-weight', String(f.title));
  root.setProperty('--display-small-weight', String(f.small));
}

export const AREA_ICON_DEFAULT: Record<Area, IconName> = {
  work: 'briefcase',
  home: 'house',
  family: 'smile',
  health: 'pulse',
  personal: 'user',
};

const LIST_ICON_DEFAULT: Record<string, IconName> = {
  watch: 'tv',
  read: 'book',
  listen: 'headphones',
  play: 'guitar',
  games: 'gamepad',
  groceries: 'cart',
};

const valid = (n: string | undefined): n is IconName => !!n && (ICON_CHOICES as string[]).includes(n);

export function useSettings() {
  return useApi<Settings>('/api/settings');
}

export function useIcons() {
  const { data } = useSettings();
  return {
    area: (a: Area): IconName => {
      const n = data?.areaIcons?.[a];
      return valid(n) ? n : AREA_ICON_DEFAULT[a];
    },
    list: (l: { id: string; name: string }): IconName => {
      const n = data?.listIcons?.[l.id];
      return valid(n) ? n : (LIST_ICON_DEFAULT[l.name.toLowerCase()] ?? 'list');
    },
  };
}
