import { type Query, type QueryClient, dehydrate, hydrate } from '@tanstack/react-query';
import { api, localDate } from '../api';

/*
 * The app opens on its last known data. What's on screen is saved to this device as it changes and put back
 * the moment the app starts, so every main screen draws at once; fresh copies then load in the background.
 * Signing out (or the server saying we're signed out) clears it.
 */

const KEY = 'pos-cache-v1';
/** Don't keep more than this much on the device. */
const MAX_BYTES = 2_000_000;
/** Older than this, a saved copy isn't worth showing. */
const MAX_AGE = 7 * 86_400_000;

type Saved = { at: number; day: string; state: unknown };

const keyText = (q: Query) => (typeof q.queryKey[0] === 'string' ? (q.queryKey[0] as string) : '');

/** Today-shaped answers are only good for the day they were saved. */
const dayBound = (q: Query) => {
  const k = keyText(q);
  return k === 'today' || k === 'done-dots' || k === 'day-progress' || k === 'catchup' || k.startsWith('/api/today');
};

const keep = (q: Query) => q.state.status === 'success' && q.queryKey[0] !== 'auth' && !String(q.queryKey[0]).startsWith('/api/auth');

export function restoreCache(qc: QueryClient) {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Saved;
    if (!saved?.state || Date.now() - saved.at > MAX_AGE) return;
    hydrate(qc, saved.state);
    // A new day: drop yesterday's Today so it can't flash before the fresh one arrives.
    if (saved.day !== localDate()) {
      for (const q of qc.getQueryCache().getAll()) if (dayBound(q)) qc.removeQueries({ queryKey: q.queryKey, exact: true });
    }
  } catch {
    /* a bad or missing copy just means a normal first load */
  }
}

/** Once the device is being handed back (signing out, or a different account), stop saving what's on screen. */
let stopped = false;

/**
 * Signing out or leaving: forget this account's copy on the device, including the offline copies of past
 * answers, and stop saving so nothing gets written back as the page goes away.
 */
export function forgetDevice() {
  stopped = true;
  clearCache();
  try {
    void caches?.delete('api');
  } catch {
    /* no Cache Storage here */
  }
}

export function clearCache() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Save what's cached, at most every couple of seconds, and right away when the app goes to the background. */
export function persistCache(qc: QueryClient) {
  let timer: number | undefined;
  const save = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (stopped) return;
    try {
      const state = dehydrate(qc, { shouldDehydrateQuery: keep });
      const text = JSON.stringify({ at: Date.now(), day: localDate(), state } satisfies Saved);
      if (text.length < MAX_BYTES) localStorage.setItem(KEY, text);
    } catch {
      /* full or unavailable storage: the app still works, just without the head start */
    }
  };
  qc.getQueryCache().subscribe((e) => {
    if (e.type !== 'updated' || e.action.type !== 'success') return;
    if (timer === undefined) timer = window.setTimeout(save, 2000);
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());
  window.addEventListener('pagehide', save);
}

/** Once the app is idle, load the other main tabs so switching to them is instant. */
export function prefetchTabs(qc: QueryClient) {
  const run = () => {
    const d = localDate();
    const jobs: [unknown[], string][] = [
      [['/api/areas'], '/api/areas'],
      [['/api/settings'], '/api/settings'],
      [['/api/lists?section=home'], '/api/lists?section=home'],
      [['upcoming', d], '/api/upcoming'],
      [['actions', 'none'], '/api/actions?area=none'],
      [['/api/people'], '/api/people'],
    ];
    for (const [queryKey, path] of jobs) void qc.prefetchQuery({ queryKey, queryFn: () => api(path), staleTime: 60_000 });
  };
  const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  window.setTimeout(() => (idle ? idle(run, { timeout: 2500 }) : run()), 1200);
}
