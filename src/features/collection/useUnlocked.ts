/**
 * What you've unlocked, for pickers anywhere in the app. Free things and unlocked things can be chosen; locked
 * ones show how to earn them. Until the Collection loads, whatever you're using now counts as yours, so
 * nothing flickers locked for a moment.
 */
import { useMemo, useSyncExternalStore } from 'react';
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
export type CollectionView = {
  items: CollectionItem[];
  found: number;
  total: number;
  /** Looks that moved into Doin' More after you earned them: yours to keep. */
  kept?: string[];
};

export const COLLECTION_KEY = ['collection'];

/*
 * Dev mode (temporary, for testing): everything counts as unlocked on this device, so every look, puzzle, and
 * medallion can be tried. It only changes what this browser shows; nothing is earned on the server.
 */
const DEV_KEY = 'pos-dev-unlock';
const devListeners = new Set<() => void>();
export const devMode = () => {
  try {
    return localStorage.getItem(DEV_KEY) === '1';
  } catch {
    return false;
  }
};
export function setDevMode(on: boolean) {
  try {
    if (on) localStorage.setItem(DEV_KEY, '1');
    else localStorage.removeItem(DEV_KEY);
  } catch {}
  devListeners.forEach((f) => f());
}
export const useDevMode = () =>
  useSyncExternalStore(
    (f) => {
      devListeners.add(f);
      return () => devListeners.delete(f);
    },
    devMode,
    () => false,
  );

export function useCollection() {
  const dev = useDevMode();
  const q = useApi<CollectionView>('/api/collection', COLLECTION_KEY);
  const data = useMemo(() => {
    if (!dev || !q.data) return q.data;
    const items = q.data.items.map((i) => ({
      ...i,
      unlocked: true,
      fresh: false,
    }));
    return { ...q.data, items, found: q.data.total };
  }, [dev, q.data]);
  return { ...q, data } as typeof q;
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
  'dot:walk',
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
  // Dev mode is the owner's testing switch; on anyone else's device it does nothing.
  if (devMode() && settings?.isOwner) return () => true;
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
export const markFirst = (name: 'catchupCleared' | 'rainyDay') => api('/api/collection/flag', { method: 'POST', body: { name } }).catch(() => {});

/**
 * For looks that moved into Doin' More after people had earned them: true if you earned it before (or it's the
 * one you're using). Until the Collection loads, the one in use counts, so nothing flickers.
 */
export function useKept(): (id: string) => boolean {
  const { data } = useCollection();
  const { data: settings } = useSettings();
  const chosen = chosenIds(settings as Chosen | undefined);
  return (x) => (data ? !!data.kept?.includes(x) : chosen.has(x));
}
