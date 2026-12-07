import type { BodyFont, HeaderFont } from '../../settings';

/**
 * Theme presets: a whole look in one tap. Each sets the page's tones for light and dark (the mode setting still
 * decides which), plus an accent and a font pairing that the person can change afterward. Paper is the
 * original look, so it overrides nothing.
 */

export type PresetId = 'paper' | 'night' | 'sage' | 'dusk' | 'sunrise' | 'ocean' | 'moss' | 'mono';

type Tones = {
  bg: string;
  surface: string;
  surface2: string;
  hover: string;
  line: string;
  line2: string;
  text: string;
  text2: string;
  text3: string;
  chip: string;
  chipText: string;
  check: string;
};

export type Preset = {
  id: PresetId;
  name: string;
  blurb: string;
  accent: string;
  headerFont: HeaderFont;
  bodyFont: BodyFont;
  light: Tones | null;
  dark: Tones | null;
};

const t = (
  bg: string,
  surface: string,
  surface2: string,
  hover: string,
  line: string,
  line2: string,
  text: string,
  text2: string,
  text3: string,
  chip: string,
  chipText: string,
  check: string,
): Tones => ({ bg, surface, surface2, hover, line, line2, text, text2, text3, chip, chipText, check });

export const PRESETS: Preset[] = [
  {
    id: 'paper',
    name: 'Paper',
    blurb: 'Warm white and deep teal. The original.',
    accent: '#1F6F68',
    headerFont: 'quicksand',
    bodyFont: 'inter',
    light: null,
    dark: null,
  },
  {
    id: 'night',
    name: 'Night',
    blurb: 'Cool ink blues, easy on the eyes.',
    accent: '#4F6BD8',
    headerFont: 'manrope',
    bodyFont: 'inter',
    light: t('#f4f6fa', '#ffffff', '#edf0f6', '#e9edf4', '#e3e7ef', '#d6dce7', '#161a24', '#5a6274', '#7c8496', '#e8ecf3', '#4a5266', '#b9c0ce'),
    dark: t('#0e1220', '#151a2b', '#1b2134', '#1f2639', '#252c42', '#2f3750', '#e7eaf3', '#a2a9bd', '#868ea5', '#20273b', '#c5cbdc', '#4a5370'),
  },
  {
    id: 'sage',
    name: 'Sage',
    blurb: 'Soft greens, like a morning garden.',
    accent: '#5E7F4F',
    headerFont: 'nunito',
    bodyFont: 'dmsans',
    light: t('#f6f7f2', '#ffffff', '#eff1ea', '#eceee6', '#e5e8de', '#d9ddd0', '#1f241d', '#5c6457', '#7d8578', '#ebeee4', '#4f574a', '#bcc3b3'),
    dark: t('#121511', '#1a1e18', '#20251e', '#232822', '#2a3027', '#343b31', '#e8ebe4', '#a6ad9f', '#8b9285', '#252a22', '#c8cec1', '#535b4e'),
  },
  {
    id: 'dusk',
    name: 'Dusk',
    blurb: 'Lavender and plum, for winding down.',
    accent: '#7A4FB5',
    headerFont: 'outfit',
    bodyFont: 'figtree',
    light: t('#f8f6f9', '#ffffff', '#f1edf3', '#eee9f1', '#e8e2ec', '#ddd5e2', '#221d27', '#645b6c', '#857c8d', '#efe9f2', '#574e60', '#c3b9ca'),
    dark: t('#16121a', '#1e1923', '#251f2b', '#29222f', '#312a38', '#3c3443', '#efe9f3', '#b0a6b8', '#938a9c', '#2a2331', '#d2c8da', '#5c5265'),
  },
  {
    id: 'sunrise',
    name: 'Sunrise',
    blurb: 'Peach and clay, warm from the start.',
    accent: '#C2602F',
    headerFont: 'quicksand',
    bodyFont: 'dmsans',
    light: t('#fdf8f4', '#ffffff', '#f8efe8', '#f6ece4', '#f0e5dc', '#e7d8cc', '#26201b', '#6b5e54', '#8c7f75', '#f5ebe2', '#62554a', '#cfc0b4'),
    dark: t('#1a1410', '#221b16', '#2a221c', '#2e251f', '#362c25', '#41362e', '#f4ece6', '#b9aca2', '#9b8e84', '#2f261f', '#dacdc2', '#64574d'),
  },
  {
    id: 'ocean',
    name: 'Ocean',
    blurb: 'Sea glass and deep water.',
    accent: '#1B7A99',
    headerFont: 'montserrat',
    bodyFont: 'inter',
    light: t('#f3f8f9', '#ffffff', '#eaf2f4', '#e6eff2', '#dfeaee', '#d0dfe4', '#142226', '#546a70', '#768b91', '#e4eef1', '#475e64', '#b3c6cc'),
    dark: t('#0d1719', '#132022', '#18282b', '#1b2c30', '#213538', '#2a4044', '#e4eff1', '#9fb4b9', '#82979c', '#1b2d31', '#c0d3d8', '#465e63'),
  },
  {
    id: 'moss',
    name: 'Moss',
    blurb: 'Olive, linen, and a bookish serif.',
    accent: '#6B7A2E',
    headerFont: 'nunito',
    bodyFont: 'serif',
    light: t('#f7f5ef', '#fffdf8', '#f0ede4', '#ece8de', '#e6e1d5', '#dad3c4', '#24221b', '#625e51', '#827d70', '#eeeadf', '#56523f', '#c4bdac'),
    dark: t('#15140f', '#1d1b15', '#24221b', '#28251e', '#302d24', '#3a362c', '#edeae0', '#aeaa9c', '#918d80', '#29261e', '#cfcabb', '#5a5548'),
  },
  {
    id: 'mono',
    name: 'Mono',
    blurb: 'Black, white, and nothing extra.',
    accent: '#1C1C1E',
    headerFont: 'inter',
    bodyFont: 'inter',
    light: t('#fafafa', '#ffffff', '#f2f2f2', '#efefef', '#e8e8e8', '#dcdcdc', '#111111', '#5e5e5e', '#808080', '#efefef', '#4f4f4f', '#c0c0c0'),
    dark: t('#0f0f0f', '#181818', '#1f1f1f', '#232323', '#2a2a2a', '#353535', '#eeeeee', '#a6a6a6', '#8a8a8a', '#232323', '#cfcfcf', '#555555'),
  },
];

export const PRESET_IDS = PRESETS.map((p) => p.id);
export const presetById = (id: string | null | undefined) => PRESETS.find((p) => p.id === id) ?? PRESETS[0];

const vars = (x: Tones) =>
  [
    `--bg:${x.bg}`,
    `--surface:${x.surface}`,
    `--surface-2:${x.surface2}`,
    `--hover:${x.hover}`,
    `--line:${x.line}`,
    `--line-2:${x.line2}`,
    `--text:${x.text}`,
    `--text-2:${x.text2}`,
    `--text-3:${x.text3}`,
    `--chip:${x.chip}`,
    `--chip-text:${x.chipText}`,
    `--check:${x.check}`,
  ].join(';');

/** Paints a preset's tones over the base look (or clears them, for Paper). Doubled :root outranks the base. */
export function applyPreset(id: string | null | undefined) {
  const p = presetById(id);
  let tag = document.getElementById('dmb-preset') as HTMLStyleElement | null;
  if (!p.light || !p.dark) {
    tag?.remove();
  } else {
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'dmb-preset';
      document.head.appendChild(tag);
    }
    tag.textContent = `:root:root{${vars(p.light)}}:root:root[data-theme='dark']{${vars(p.dark)}}`;
  }
  document.documentElement.dataset.preset = p.id;
}

/** The page color for the browser's toolbar, for the current preset and mode. */
export function presetBg(id: string | null | undefined, mode: 'light' | 'dark') {
  const p = presetById(id);
  return (mode === 'dark' ? p.dark?.bg : p.light?.bg) ?? (mode === 'dark' ? '#131314' : '#FBFAF8');
}
