/**
 * Home Screen icons: the day line and its dot, in a few colorways. Classic is the original; the rest come with
 * Doin' More. The pictures live in public/icons, one set per icon (see scripts/make-icons.py).
 */
export type AppIcon = { id: string; name: string; bg: string; bg2?: string; fg: string };

export const APP_ICONS: AppIcon[] = [
  { id: 'classic', name: 'Classic', bg: '#1c1c1e', fg: '#ffffff' },
  { id: 'paper', name: 'Paper', bg: '#f4f1ea', fg: '#1c1c1e' },
  { id: 'teal', name: 'Teal', bg: '#1F6F68', fg: '#ffffff' },
  { id: 'night', name: 'Night', bg: '#0e1220', fg: '#c7d4ff' },
  { id: 'sunrise', name: 'Sunrise', bg: '#F6C08E', bg2: '#E9806B', fg: '#4a1f10' },
  { id: 'forest', name: 'Forest', bg: '#1f3a2b', fg: '#efe7cf' },
  { id: 'plum', name: 'Plum', bg: '#3a1838', fg: '#f6c9e6' },
  { id: 'gold', name: 'Gold', bg: '#D9A53A', fg: '#2a1d08' },
];
export const APP_ICON_IDS = APP_ICONS.map((x) => x.id) as [string, ...string[]];
