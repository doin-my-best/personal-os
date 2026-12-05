/**
 * Themes set the whole palette (stored as the `palette` setting; `theme` is the light/dark mode).
 * The accent color is chosen per theme, from that theme's swatches or a custom color.
 */
export type ThemeId = 'calm' | 'cyberpunk';

export type ThemeDef = {
  label: string;
  /** Themes that only come in dark ignore the light/dark setting. */
  darkOnly: boolean;
  accent: string;
  swatches: string[];
  /** Colors for the little preview card in Settings. */
  preview: { bg: string; surface: string; line: string; text: string; dot: string };
  /** Corner scale for rounded corners and circles (1 keeps them as designed). */
  corners: { rs: number; rr: number };
};

export const THEMES: Record<ThemeId, ThemeDef> = {
  calm: {
    label: 'Calm',
    darkOnly: false,
    accent: '#1F6F68',
    swatches: ['#1F6F68', '#3E5FCB', '#B4532A', '#7A4FB5', '#2F7D32', '#1C1C1E'],
    preview: { bg: '#FBFAF8', surface: '#FFFFFF', line: '#E2DFD8', text: '#64646A', dot: '' },
    corners: { rs: 1, rr: 1 },
  },
  cyberpunk: {
    label: 'Cyberpunk',
    darkOnly: true,
    accent: '#FF5F56',
    swatches: ['#FF5F56', '#5EF6FF', '#FCEE0A', '#FF2E88'],
    preview: { bg: '#0B0A0F', surface: '#120C11', line: '#47202A', text: '#D8776C', dot: '#5EF6FF' },
    corners: { rs: 0.2, rr: 0.08 },
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

export function themeOf(id: string | undefined): ThemeId {
  return id && id in THEMES ? (id as ThemeId) : 'calm';
}

/** The accent in use: Calm keeps the original accent setting; other themes keep their own. */
export function accentFor(s: { palette?: string; accent: string; accents?: Partial<Record<ThemeId, string>> }): string {
  const id = themeOf(s.palette);
  if (id === 'calm') return s.accent;
  return s.accents?.[id] ?? THEMES[id].accent;
}
