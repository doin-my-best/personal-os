/**
 * What you've unlocked, for pickers anywhere in the app. Free things and unlocked things can be chosen; locked
 * ones show how to earn them. Until the Collection loads, whatever you're using now counts as yours, so
 * nothing flickers locked for a moment.
 */
import { api, useApi } from '../../api';
import { useSettings } from '../../settings';

export type Section = 'line' | 'theme' | 'accent' | 'dot' | 'finish' | 'play' | 'recap' | 'badge' | 'surprise' | 'icon';

export type CollectionItem = {
  id: string;
  section: Section;
  name: string;
  hint: string;
  free: boolean;
  surprise: boolean;
  placeholder: boolean;
  unlocked: boolean;
  unlockedAt: string | null;
  progress: { current: number; target: number } | null;
  /** Unlocked, not celebrated yet. */
  fresh: boolean;
};
export type CollectionView = { items: CollectionItem[]; found: number; total: number };

export const COLLECTION_KEY = ['collection'];

export function useCollection() {
  return useApi<CollectionView>('/api/collection', COLLECTION_KEY);
}

/** Collection ids for settings values. The paper plane's style id is 'plane'. */
export const lineId = (styleId: string) => `line:${styleId === 'plane' ? 'paperPlane' : styleId}`;
export const accentId = (hex: string) => `accent:${hex.toUpperCase()}`;

/** Free from the start, so they're never locked, even before the Collection loads. */
const FREE = new Set([
  'line:none',
  'line:comet',
  'theme:paper',
  'accent:#1F6F68',
  'accent:#3E5FCB',
  'accent:#1C1C1E',
  'dot:classic',
  'finish:pop',
  'recap:classic',
  'play:bubbles',
  'play:spinner',
  'play:switches',
  'play:breathe',
  'icon:classic',
]);

type Chosen = {
  timelineStyle?: string;
  accent?: string;
  themePreset?: string;
  dotStyle?: string;
  finishStyle?: string;
  recapLook?: string;
};

/** The ids of what's in use now. */
function chosenIds(s: Chosen | undefined) {
  if (!s) return new Set<string>();
  return new Set(
    [
      s.timelineStyle && lineId(s.timelineStyle),
      s.accent && accentId(s.accent),
      s.themePreset && `theme:${s.themePreset}`,
      s.dotStyle && `dot:${s.dotStyle}`,
      s.finishStyle && `finish:${s.finishStyle}`,
      s.recapLook && `recap:${s.recapLook}`,
    ].filter(Boolean) as string[],
  );
}

export function useUnlocked(): (id: string) => boolean {
  const { data } = useCollection();
  const { data: settings } = useSettings();
  const chosen = chosenIds(settings as Chosen | undefined);
  const id = (x: string) => (x.startsWith('accent:') ? accentId(x.slice(7)) : x);
  if (!data) return (x) => FREE.has(id(x)) || chosen.has(id(x));
  const open = new Set(data.items.filter((i) => i.unlocked).map((i) => i.id));
  // Something in use stays usable, even if it was chosen before it had to be earned.
  return (x) => FREE.has(id(x)) || open.has(id(x)) || chosen.has(id(x));
}

/** How to earn a locked item ("Finish 50 tasks, 34 so far"), or null when it's yours. */
export function useLockHint(): (id: string) => string | null {
  const { data } = useCollection();
  const unlocked = useUnlocked();
  return (x) => {
    if (unlocked(x)) return null;
    const key = x.startsWith('accent:') ? accentId(x.slice(7)) : x;
    const item = data?.items.find((i) => i.id === key);
    if (!item) return 'Keep going to unlock this';
    if (item.progress && item.progress.current > 0) return `${item.hint}, ${item.progress.current} so far`;
    return item.hint;
  };
}

/** Remember a one-time first, like emptying Catch up. */
export const markFirst = (name: 'catchupCleared') => api('/api/collection/flag', { method: 'POST', body: { name } }).catch(() => {});
