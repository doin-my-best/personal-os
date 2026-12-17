import type { BodyFont, HeaderFont } from '../../settings';

/**
 * Theme presets: a whole look in one tap. Each sets the page's tones for light and dark (the mode setting still
 * decides which), plus an accent and a font pairing that the person can change afterward. Paper is the
 * original look, so it overrides nothing.
 */

export type PresetId =
  | 'paper'
  | 'night'
  | 'sage'
  | 'dusk'
  | 'sunrise'
  | 'ocean'
  | 'moss'
  | 'mono'
  | 'neon'
  | 'tracker'
  | 'pastel'
  | 'parchment'
  | 'antigrav'
  | 'crystal'
  | 'hellforge'
  | 'campgold'
  | 'nightvision'
  | 'pocket'
  | 'systemgray'
  | 'hudson'
  | 'shire'
  | 'peony'
  | 'lilac'
  | 'rosegold'
  | 'spiral'
  | 'kida'
  | 'ember'
  | 'lagoon'
  | 'orchard'
  | 'velvet'
  | 'custom';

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
  /** The second wave of looks, shown after the originals in the picker. */
  more?: boolean;
  /** Part of the Doin' More pack: for supporters, apart from the Collection. */
  supporter?: boolean;
  /** Earned in the Collection once, now in the pack: anyone who earned it before keeps it. */
  grandfathered?: boolean;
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
  /*
   * The second wave: moods borrowed from games, films, and old screens, in original form. Each also gets a little
   * shape of its own (corners, edges, letterspacing) in looks.css, keyed on data-preset.
   */
  {
    // A glitchy neon menu: hot red lines on near-black chrome, chamfered corners.
    id: 'neon',
    name: 'Neon Static',
    blurb: 'Hot red lines on black chrome, cut corners, a little glitch.',
    accent: '#C62F2A',
    headerFont: 'rajdhani',
    bodyFont: 'rajdhani',
    more: true,
    light: t('#f3f0ec', '#fffdfb', '#ece6e1', '#ebe3dd', '#ecd3cf', '#e2b8b2', '#16111a', '#5a4b55', '#776670', '#f1e3df', '#5c3a3c', '#d7aaa4'),
    dark: t('#0a090e', '#121019', '#18151f', '#1c1823', '#3a1c22', '#58262d', '#f4ebe6', '#c8b8b2', '#a8968f', '#1d1219', '#ffb3ab', '#6b2f35'),
  },
  {
    // Retro sci-fi console: wide, squared, extended capitals (the classic deep-space type look), monospace readouts,
    // and cool fluorescent console panels in the light. In the dark it's the hero: an old CRT, phosphor green on
    // near-black, faint scanlines, and a soft glow on headings only.
    // The id stays 'tracker' so saved settings and the Collection unlock carry over.
    id: 'tracker',
    name: 'Used Future',
    blurb: 'Wide capitals, monospace readouts, and a phosphor-green CRT glow.',
    accent: '#1D6B3A',
    headerFont: 'michroma',
    bodyFont: 'inter',
    more: true,
    light: t('#e3e8e4', '#f3f5f2', '#e9eee9', '#dde4de', '#c7d0c9', '#a6b2a9', '#18201c', '#3f4b44', '#56635b', '#e3eae4', '#2c3b32', '#8fa596'),
    dark: t('#050806', '#0a100c', '#0e1611', '#122019', '#1d3326', '#2c4d38', '#b9f5c4', '#8fd49d', '#6eae7e', '#0f1c14', '#9cf0a8', '#2f5a3c'),
  },

  {
    // A symmetrical pink hotel lobby: cream, plum, and a tidy geometric sans.
    id: 'pastel',
    name: 'Pastel Hotel',
    blurb: 'Pink, cream, and plum. Perfectly centered.',
    accent: '#8E3B5C',
    headerFont: 'jost',
    bodyFont: 'jost',
    more: true,
    light: t('#fbeef0', '#fffaf7', '#f7e4e7', '#f5dde1', '#f0d4d9', '#e6c0c7', '#3b1f2b', '#704b59', '#8c6573', '#f7e1e5', '#6e4656', '#d9b3bd'),
    dark: t('#24151c', '#2e1c24', '#36222b', '#3b252f', '#452c37', '#523542', '#fbe9ee', '#d0aeb9', '#b48f9c', '#3c2530', '#f0cdd7', '#6d4a58'),
  },
  {
    // A dungeon master's notes: parchment, oxblood ink, and engraved capitals.
    id: 'parchment',
    name: 'Parchment & Dice',
    blurb: 'Parchment, oxblood, and engraved capitals.',
    accent: '#8B1E1E',
    headerFont: 'cinzel',
    bodyFont: 'serif',
    more: true,
    light: t('#f3e9d2', '#fbf5e6', '#efe2c6', '#ecdcbd', '#e2d0aa', '#d4bd8f', '#2b1d10', '#614a30', '#755e41', '#eadab6', '#5a4126', '#c5ad80'),
    dark: t('#17120c', '#201911', '#281f15', '#2c2218', '#3a2d1e', '#483826', '#f0e4cc', '#c4b08f', '#a89474', '#2e2418', '#e0cfae', '#6e5a40'),
  },
  {
    // A late-90s anti-gravity racing menu: clean white, electric cyan, wide type, no curves.
    id: 'antigrav',
    name: 'Anti-Grav',
    blurb: 'Electric cyan, wide type, and clean white space.',
    accent: '#006A94',
    headerFont: 'michroma',
    bodyFont: 'dmsans',
    more: true,
    light: t('#f2f4f5', '#ffffff', '#e8edf0', '#e3e9ec', '#dde4e8', '#c9d3d9', '#0b1a24', '#4a5b66', '#63747e', '#e4ecf0', '#3b4c57', '#b3c1c9'),
    dark: t('#070b10', '#0d141b', '#121b24', '#16212b', '#1c2a35', '#263845', '#e8f4fa', '#9fb6c3', '#83a0b0', '#15212b', '#c6dbe6', '#3d5564'),
  },
  {
    // A classic 16-bit RPG menu: every card is a deep blue window fading downward, with a rounded white border,
    // white pixel type, and a crisp drop shadow. The page behind is black in the dark and pale blue in the light.
    id: 'crystal',
    name: 'Crystal Menu',
    blurb: 'Blue menu windows, white borders, and pixel type. Press start.',
    accent: '#2E4FC9',
    headerFont: 'dotgothic',
    bodyFont: 'dotgothic',
    more: true,
    light: t('#cfd6f1', '#e9edfb', '#c3cbec', '#bcc5ea', '#a9b4e2', '#8d9bd8', '#0b1242', '#323d78', '#3d4884', '#c6cff0', '#24306a', '#8a97d4'),
    dark: t('#03040f', '#0b1150', '#101763', '#141c70', '#2a3790', '#4d5bb4', '#ffffff', '#d8defb', '#b8c2f0', '#121a6a', '#e4e9ff', '#4d5bb4'),
  },

  {
    // A cathedral's crypt by torchlight: near-black stone, dried-blood red, tarnished gold and bone, with sharp,
    // carved, old-world capitals.
    id: 'hellforge',
    name: 'Hellforge',
    blurb: 'Black stone, dried blood, and tarnished gold. Carved capitals.',
    accent: '#8E1A12',
    headerFont: 'metamorphous',
    bodyFont: 'serif',
    more: true,
    light: t('#e4ded3', '#f1ede5', '#dad2c4', '#d4cbbb', '#c9bba5', '#b29f84', '#1a1311', '#52423a', '#63534a', '#dbd1c1', '#45352d', '#a8957a'),
    dark: t('#0a0807', '#13100e', '#191512', '#1f1915', '#2d2420', '#43352c', '#e5d8be', '#b8a685', '#9a8a6d', '#1c1613', '#dac79c', '#5a4636'),
  },

  {
    // A camp by the fire before the big adventure: deep purple, gilded gold, and an elegant serif.
    id: 'campgold',
    name: 'Camp Gold',
    blurb: 'Deep purple, gilded gold, and an old-world serif.',
    accent: '#8A6A1C',
    headerFont: 'cormorant',
    bodyFont: 'serif',
    more: true,
    light: t('#f5f0f7', '#fffcff', '#ede4f1', '#e9dfee', '#e0d3e7', '#cfbcd9', '#24132f', '#5c4869', '#705c7d', '#ece1f1', '#4e3a5c', '#c1aecd'),
    dark: t('#140c1d', '#1d1229', '#241733', '#291a3a', '#3a2852', '#4a3466', '#f1e9f6', '#c9b8d6', '#ac99bb', '#2a1b3c', '#e6d3a3', '#6a5288'),
  },
  {
    // An investigation camera at 3 AM: one glowing green, a little grain, everything else dark.
    id: 'nightvision',
    name: 'Night Vision',
    blurb: 'A green glow in the dark, with a little grain.',
    accent: '#17703A',
    headerFont: 'techmono',
    bodyFont: 'dmsans',
    more: true,
    light: t('#e6efe7', '#f3f8f3', '#dbe7dc', '#d6e3d7', '#c7d8c8', '#afc6b1', '#0b1f0f', '#3c5a41', '#4f6d55', '#d8e5d9', '#2f4d35', '#a0bba4'),
    dark: t('#020502', '#071009', '#0a160c', '#0d1b10', '#143a1b', '#1d5226', '#c8ffd2', '#8fd99e', '#6dba7e', '#0c1f10', '#aef0bb', '#2b6b37'),
  },
  {
    // An old handheld's four-shade olive screen, with chunky pixel capitals.
    id: 'pocket',
    name: 'Pocket Green',
    blurb: 'Four shades of olive and chunky pixel type.',
    accent: '#306230',
    headerFont: 'pressstart',
    bodyFont: 'dmsans',
    more: true,
    light: t('#c9d79a', '#d8e3ae', '#bccb8a', '#b6c682', '#a8bb74', '#8fa65a', '#0f380f', '#2c552c', '#3a5f3a', '#bccb8a', '#1f4a1f', '#7f9a4c'),
    dark: t('#0f1f0f', '#173017', '#1d3a1d', '#214221', '#2c522c', '#3a663a', '#c9d79a', '#a3bd7c', '#8aa669', '#1f3d1f', '#bccf8c', '#4a6e3a'),
  },
  {
    // A late-90s desktop: platinum gray, crisp black outlines, square windows, and a blocky system font.
    id: 'systemgray',
    name: 'System Gray',
    blurb: 'Platinum gray, crisp black outlines, square windows.',
    accent: '#3B3BB3',
    headerFont: 'pixelify',
    bodyFont: 'inter',
    more: true,
    light: t('#dddddd', '#eeeeee', '#d4d4d4', '#cccccc', '#b5b5b5', '#8f8f8f', '#000000', '#3b3b3b', '#555555', '#d0d0d0', '#222222', '#777777'),
    dark: t('#1b1b1b', '#262626', '#2d2d2d', '#333333', '#444444', '#555555', '#f2f2f2', '#bdbdbd', '#9a9a9a', '#303030', '#dddddd', '#666666'),
  },
  {
    // The colonial marines, deep in a terraforming colony: blue-steel bulkheads, hazard stripes on every panel,
    // stenciled capitals, and tracker readouts. Light is the ship's cold gray corridors; dark is the colony after
    // the lights went out, where the day line's dot pings like a motion tracker.
    id: 'hudson',
    name: 'Talk to Me, Hudson!',
    blurb: 'Blue-steel bulkheads, hazard stripes, stenciled capitals, and a motion tracker ping.',
    accent: '#9A7400',
    headerFont: 'stencil',
    bodyFont: 'techmono',
    more: true,
    light: t('#d5dadc', '#e7ebec', '#ccd2d5', '#c4cbce', '#b5bdc1', '#959fa5', '#0e1418', '#3a464d', '#4e5a61', '#c9d0d3', '#27323a', '#87929a'),
    dark: t('#070a0d', '#0e1418', '#131b20', '#172128', '#22303a', '#334552', '#d7e2e8', '#9fb0ba', '#82939e', '#121a20', '#f2c94c', '#3c4d59'),
  },
  {
    // A hobbit hole on a lazy morning: meadow cream, a round green door, a glint of gold, and carved capitals.
    // By night it's the hearth: deep moss and candle gold.
    id: 'shire',
    name: 'Second Breakfast',
    blurb: 'Meadow cream, a round green door, and a glint of gold.',
    accent: '#2F5D3A',
    headerFont: 'cinzel',
    bodyFont: 'serif',
    more: true,
    light: t('#f2efdf', '#fbf9ef', '#e9e5cf', '#e4dfc6', '#dcd5b8', '#c8bd95', '#1f2416', '#4f5640', '#646a52', '#e5e2c6', '#3e4630', '#b4aa82'),
    dark: t('#10130d', '#171b12', '#1d2217', '#22281b', '#2f3726', '#3f4a33', '#efe8cf', '#c3bb9b', '#a59e80', '#1f2618', '#e0c77a', '#5a6448'),
  },
  {
    // A florist's back room: soft petal pink, deep rose, and an elegant high-contrast serif.
    id: 'peony',
    name: 'Peony',
    blurb: 'Petal pink, deep rose, and an elegant serif.',
    accent: '#B23A5B',
    headerFont: 'cormorant',
    bodyFont: 'figtree',
    more: true,
    light: t('#fcf1f2', '#fffafa', '#f8e6e8', '#f6e0e3', '#f0d6da', '#e5bfc6', '#3a1d25', '#6f4a54', '#8a6570', '#f8e0e4', '#7a3b4c', '#dbb0ba'),
    dark: t('#1e1216', '#28181e', '#301d24', '#35202a', '#432a33', '#553540', '#fbe8ec', '#d6b0ba', '#b9909c', '#36202a', '#f6c2cf', '#6e4652'),
  },
  {
    // Early evening in a lavender field: soft lilac, violet ink, and friendly rounded type.
    id: 'lilac',
    name: 'Lilac Hour',
    blurb: 'Soft lilac, violet ink, and friendly rounded type.',
    accent: '#6E4BB0',
    headerFont: 'nunito',
    bodyFont: 'outfit',
    more: true,
    light: t('#f6f2fb', '#fdfbff', '#ede6f6', '#e9e1f4', '#e2d8ef', '#cfc0e3', '#261c36', '#5a4d6e', '#716486', '#ebe3f6', '#4e3d6b', '#bcaed3'),
    dark: t('#15111d', '#1d1828', '#241e31', '#282236', '#342c45', '#443a59', '#f1ebfa', '#c7bad9', '#a99abd', '#2a2238', '#d8c6f5', '#5f5277'),
  },
  {
    // Champagne and blush, with rose gold for the details and a light, airy sans.
    id: 'rosegold',
    name: 'Rose Gold',
    blurb: 'Champagne and blush, with rose gold for the details.',
    accent: '#9A5541',
    headerFont: 'montserrat',
    bodyFont: 'dmsans',
    more: true,
    light: t('#f8f1ea', '#fffbf7', '#f1e6dc', '#eee1d5', '#e8d8ca', '#d9c2ae', '#33231b', '#6a5346', '#826a5d', '#f0e2d6', '#6b4636', '#cfb39d'),
    dark: t('#1a1411', '#231b17', '#2a211c', '#2f2520', '#3b2f28', '#4c3d34', '#f7ebe2', '#d0bcaf', '#b39f92', '#30251f', '#f0c9b5', '#6a5548'),
  },
  {
    // Industrial grit: bone-white paper, rust, and black, typewriter type, hard edges, and a little static. In the
    // dark it's a concrete basement lit by one red bulb.
    id: 'spiral',
    name: 'Downward Spiral',
    blurb: 'Rust, bone, and black. Typewriter type, hard edges, a little static.',
    accent: '#8E2F1C',
    headerFont: 'techmono',
    bodyFont: 'techmono',
    more: true,
    light: t('#e6e1d6', '#efebe2', '#dcd6c8', '#d6cfbf', '#c8bfac', '#a99f89', '#141210', '#45403a', '#5b554d', '#d9d2c2', '#3a332c', '#958a74'),
    dark: t('#0a0a0a', '#121111', '#181716', '#1d1b1a', '#2a2624', '#3d3633', '#e8e2d6', '#b8afa2', '#9a9184', '#1a1716', '#e7836c', '#55443d'),
  },
  {
    // A glacier at dawn: icy white, cold blue, clean quiet type, with one red mark. By night, deep polar blue.
    id: 'kida',
    name: 'Kid A',
    blurb: 'Icy white, glacier blue, and one red mark.',
    accent: '#2E5F8A',
    headerFont: 'manrope',
    bodyFont: 'inter',
    more: true,
    light: t('#eef3f7', '#fbfdff', '#e3ebf1', '#dde6ee', '#d5e0e9', '#bccbd8', '#14202b', '#465867', '#5c6f7e', '#e1eaf2', '#2f4658', '#a9bccb'),
    dark: t('#0a1018', '#101824', '#15202e', '#192535', '#223146', '#2f425c', '#e6f0f8', '#aec2d3', '#8fa6ba', '#162233', '#b9d6f0', '#3d5470'),
  },
];

/* ---------- Building a whole palette from three colors ---------- */

const hex = (c: string) => {
  const m = c.replace('#', '');
  const v = m.length === 3 ? m.split('').map((x) => x + x).join('') : m.padEnd(6, '0').slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) || 0);
};
const toHex = (rgb: number[]) => `#${rgb.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`;
/** `a` with `amt` (0 to 1) of `b` mixed in. */
export const mix = (a: string, b: string, amt: number) => {
  const x = hex(a);
  const y = hex(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * amt));
};
/** How light a color looks, 0 to 1. */
export const luminance = (c: string) => {
  const [r, g, b] = hex(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast between two colors, 1 to 21. */
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/** The three colors you pick for a theme; every other tone is worked out from them. */
export type Base = { bg: string; surface: string; text: string };

/** A full set of tones from a page color, a card color, and a text color. */
export function tonesFrom({ bg, surface, text }: Base): Tones {
  return t(
    bg,
    surface,
    mix(surface, text, 0.04),
    mix(bg, text, 0.06),
    mix(bg, text, 0.12),
    mix(bg, text, 0.22),
    text,
    mix(text, bg, 0.3),
    mix(text, bg, 0.46),
    mix(bg, text, 0.07),
    mix(text, bg, 0.18),
    mix(bg, text, 0.3),
  );
}

/* ---------- The supporter pack: four looks for Doin' More ---------- */

const pack = (p: Omit<Preset, 'light' | 'dark'> & { light: Base; dark: Base }): Preset => ({
  ...p,
  supporter: true,
  light: tonesFrom(p.light),
  dark: tonesFrom(p.dark),
});

PRESETS.push(
  pack({
    // A fire burned down to coals: warm stone and copper by day, embers glowing in the dark.
    id: 'ember',
    name: 'Ember',
    blurb: 'Warm stone, copper, and glowing coals.',
    accent: '#C2562B',
    headerFont: 'montserrat',
    bodyFont: 'dmsans',
    light: { bg: '#f6f1ec', surface: '#fffaf6', text: '#2a1d17' },
    dark: { bg: '#17110e', surface: '#211915', text: '#f3e6dc' },
  }),
  pack({
    // Shallow water over white sand: bright turquoise and sea glass, then the lagoon at night.
    id: 'lagoon',
    name: 'Lagoon',
    blurb: 'Sea glass, white sand, and turquoise.',
    accent: '#0E8C8C',
    headerFont: 'nunito',
    bodyFont: 'figtree',
    light: { bg: '#eef7f5', surface: '#fbfffe', text: '#10302f' },
    dark: { bg: '#071a1c', surface: '#0d2427', text: '#dff4f1' },
  }),
  pack({
    // Apples on the branch: crisp cream, leaf green, and a red you can almost taste.
    id: 'orchard',
    name: 'Orchard',
    blurb: 'Crisp cream, leaf green, and apple red.',
    accent: '#B23A3A',
    headerFont: 'cormorant',
    bodyFont: 'serif',
    light: { bg: '#f7f5ea', surface: '#fffef7', text: '#23291b' },
    dark: { bg: '#121510', surface: '#1b2018', text: '#eef0e2' },
  }),
  pack({
    // A velvet curtain: soft blush by day, deep plum and gold by night.
    id: 'velvet',
    name: 'Velvet',
    blurb: 'Blush, deep plum, and a touch of gold.',
    accent: '#7B3B6E',
    headerFont: 'manrope',
    bodyFont: 'inter',
    light: { bg: '#f8f1f4', surface: '#fffbfd', text: '#2c1828' },
    dark: { bg: '#170f17', surface: '#221722', text: '#f3e3ef' },
  }),
);

/**
 * Five of the game and movie looks joined the pack (Doin' More). Anyone who earned one before keeps it; see
 * MOVED_TO_PACK on the server. They show after the original four.
 */
export const MOVED_TO_PACK = ['crystal', 'hellforge', 'hudson', 'pocket', 'shire'];
for (const p of PRESETS)
  if (MOVED_TO_PACK.includes(p.id)) {
    p.supporter = true;
    p.grandfathered = true;
    p.more = false;
  }

/** Your own theme, made in the theme maker. Stands in until your colors arrive. */
export const CUSTOM: Preset = {
  id: 'custom',
  name: 'Your theme',
  blurb: 'Made by you.',
  accent: '#1F6F68',
  headerFont: 'quicksand',
  bodyFont: 'inter',
  supporter: true,
  light: tonesFrom({ bg: '#fbfaf8', surface: '#ffffff', text: '#1c1c1e' }),
  dark: tonesFrom({ bg: '#131314', surface: '#1b1b1d', text: '#ececee' }),
};

/** What you've made in the theme maker: a page, card, and text color for light and for dark. */
export type CustomTheme = { light: Base; dark: Base };
let custom: CustomTheme | null = null;
/** The app hands over your saved colors so the custom look can paint them. */
export const setCustomTheme = (c: CustomTheme | null | undefined) => {
  custom = c ?? null;
};
const customPreset = (): Preset =>
  custom ? { ...CUSTOM, light: tonesFrom(custom.light), dark: tonesFrom(custom.dark) } : CUSTOM;

export const PRESET_IDS = [...PRESETS.map((p) => p.id), 'custom' as const];
export const presetById = (id: string | null | undefined) =>
  id === 'custom' ? customPreset() : (PRESETS.find((p) => p.id === id) ?? PRESETS[0]);

/** Nudges a quiet text color toward the main text until it reads at 4.5:1 on both the page and the cards. */
export const readable = (quiet: string, text: string, bg: string, surface: string) => {
  let c = quiet;
  for (let i = 1; i <= 20 && (contrast(c, bg) < 4.5 || contrast(c, surface) < 4.5); i++) c = mix(quiet, text, i * 0.05);
  return c;
};

const vars = (x: Tones) =>
  [
    `--bg:${x.bg}`,
    `--surface:${x.surface}`,
    `--surface-2:${x.surface2}`,
    `--hover:${x.hover}`,
    `--line:${x.line}`,
    `--line-2:${x.line2}`,
    `--text:${x.text}`,
    `--text-2:${readable(x.text2, x.text, x.bg, x.surface)}`,
    `--text-3:${readable(x.text3, x.text, x.bg, x.surface)}`,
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
