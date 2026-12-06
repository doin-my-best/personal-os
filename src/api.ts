import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useUI } from './ui';

/** An area's id (a slug like "work"). Areas are rows the user manages; see useAreas. */
export type Area = string;
/** An area as GET /api/areas returns it, with its open top-level task and note counts. */
export type AreaInfo = { id: string; name: string; icon: string; color: string; sort: number; numbered: boolean; open: number; notes: number };
export const AREA_CAP = 10;
export type Status = 'open' | 'waiting' | 'someday' | 'done' | 'dropped';

export type TaskItem = {
  type: 'task';
  id: string;
  number: string | null;
  title: string;
  status: Status;
  dueDate: string | null;
  flagged: boolean;
  area: Area | null;
  parentId: string | null;
  parentNumber: string | null;
  parentTitle: string | null;
  subOpen: number;
  subTotal: number;
  recurrence: string | null;
  body: string;
  completedAt: string | null;
};
export type Item = TaskItem;
export type TaskRef = { id: string; number: string | null; title: string; area: Area | null };
export type NoteRef = { id: string; kind: string; title: string; date: string | null; startTime: string | null };
export type TaskDetailData = { task: TaskItem; subtasks: TaskItem[]; notes: NoteRef[] };

export const taskLabel = (t: { title: string }) => t.title;

export type Habit = {
  id: string;
  name: string;
  /** check: once a day. count: reach a target, like 8 glasses. */
  kind: 'check' | 'count';
  target: number;
  /** What a count counts, like "glasses". */
  unit: string;
  /** Weekdays it applies to: Sunday = 1 ... Saturday = 64, 127 = every day. */
  days: number;
  area: string | null;
  note: string;
  archived: boolean;
  sort: number;
  today: number;
  scheduledToday: boolean;
  week: { date: string; value: number; scheduled: boolean }[];
  /** Scheduled days met in a row, the longest run ever, and whether today's keeps it going. */
  streak: { current: number; best: number; atRisk: boolean };
  /** Only from /api/habits?history=N: the last N days, oldest first. */
  history?: { date: string; value: number; scheduled: boolean }[];
};

export type Meeting = {
  id: string;
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  taskId: string | null;
  people: { id: string; name: string }[];
};

/** One occurrence on the calendar: your own event or one from a connected calendar. */
export type Occurrence = {
  id: string;
  source: 'own' | 'calendar';
  eventId: string | null;
  calendarId: string;
  calendar: string;
  color: string;
  title: string;
  /** ISO instants for timed events; YYYY-MM-DD (end exclusive) for all-day ones. */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  area: string | null;
  recurrence: string | null;
  people: { id: string; name: string }[];
};

export type EventRow = {
  id: string;
  title: string;
  date: string;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  area: string | null;
  recurrence: string | null;
  until: string | null;
  body: string;
  repeat?: string;
};
export type EventDetail = {
  event: EventRow;
  people: { id: string; name: string }[];
  backlinks: { id: string; kind: string; title: string; date: string | null }[];
};

export type TodayData = {
  date: string;
  items: Item[];
  waiting: Item[];
  done: Item[];
  meetings: Meeting[];
  /** Your own events today. Connected calendars come from /api/events. */
  events?: Occurrence[];
  daily: { id: string | null; body: string };
  habits: Habit[];
  counts: { inbox: number; review: number; catchup?: number };
};

export class AuthError extends Error {}

/** A request the server turned down, such as a 404 for something that was just deleted. */
export class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/* ---------- dates ---------- */

export function localDate(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export const today = () => localDate();
export function addDays(s: string, n: number): string {
  const [y, m, d] = s.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + n));
}
export function parseDate(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function nextWeekday(from: string, weekday: number) {
  let d = addDays(from, 1);
  while (parseDate(d).getDay() !== weekday) d = addDays(d, 1);
  return d;
}
export function friendlyDate(s: string | null, base = today()): string {
  if (!s) return '';
  if (s === base) return 'Today';
  if (s === addDays(base, 1)) return 'Tomorrow';
  if (s === addDays(base, -1)) return 'Yesterday';
  const d = parseDate(s);
  const diff = (d.getTime() - parseDate(base).getTime()) / 86_400_000;
  if (diff > 0 && diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  const sameYear = d.getFullYear() === parseDate(base).getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
export function formatTime(t: string | null) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const hh = h % 12 || 12;
  return `${hh}:${String(m).padStart(2, '0')}`;
}
export function formatTimeFull(t: string | null) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const hh = h % 12 || 12;
  return `${m ? formatTime(t) : hh} ${h < 12 ? 'AM' : 'PM'}`;
}

/* ---------- fetch ---------- */

/** Where the app lives, without the trailing slash ("/os"). */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const sep = path.includes('?') ? '&' : '?';
  const url = BASE + (path.startsWith('/api/auth') ? path : `${path}${sep}date=${today()}`);
  const res = await fetch(url, {
    method: opts.method ?? 'GET',
    credentials: 'same-origin',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) throw new AuthError('Not signed in');
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(data?.error ?? `Something went sideways (${res.status}). Try again.`, res.status);
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Ask even when the phone thinks it's offline: the service worker answers from its last copy.
      networkMode: 'offlineFirst',
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      // Retry network hiccups, but not answers like "not found" that won't change on a retry.
      retry: (n, e) => !(e instanceof AuthError) && !(e instanceof HttpError && e.status < 500) && n < 2,
    },
  },
});

export function useApi<T = any>(path: string | null, key?: unknown[]) {
  return useQuery<T>({ queryKey: key ?? [path], queryFn: () => api<T>(path!), enabled: !!path });
}

/* ---------- Changes feel instant ----------
 * A change shows on screen in the same frame (an optimistic edit of whatever is cached), the request goes out
 * at once, and the follow-up refresh happens quietly in the background. Callers that await act() wait only for
 * the server's answer, never for every list on screen to reload.
 */

let refreshTimer: number | undefined;
let refreshNotBefore = 0;

/** Refresh every list in the background, once, shortly after the last change (several changes share one refresh). */
export function scheduleRefresh(delay = 150) {
  window.clearTimeout(refreshTimer);
  const wait = Math.max(delay, refreshNotBefore - Date.now());
  refreshTimer = window.setTimeout(() => void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'auth' }), wait);
}

/** Hold the background refresh for a moment, e.g. while a finished row plays its celebration before tucking away. */
export function holdRefresh(ms: number) {
  refreshNotBefore = Math.max(refreshNotBefore, Date.now() + ms);
}

/** A change to send. `predict: false` skips the instant edit of cached copies (the caller shows its own state). */
type Change = { path: string; method?: string; body?: unknown; predict?: boolean };

/** Fields a change can safely copy straight into cached copies of the same thing. */
const TASK_FIELDS = ['status', 'dueDate', 'title', 'area', 'flagged', 'notes', 'waitingOn', 'recurrence'];

/** Merge `fields` into every cached object with this id (that passes `match`), wherever it sits in the data. */
function patchCached(qc: QueryClient, id: string, fields: Record<string, unknown>, match: (o: Record<string, unknown>) => boolean) {
  const touched: [readonly unknown[], unknown][] = [];
  const walk = (v: unknown, depth: number): unknown => {
    if (depth > 6 || !v || typeof v !== 'object') return v;
    if (Array.isArray(v)) {
      let changed = false;
      const out = v.map((x) => {
        const y = walk(x, depth + 1);
        if (y !== x) changed = true;
        return y;
      });
      return changed ? out : v;
    }
    const o = v as Record<string, unknown>;
    if (o.id === id && match(o)) return { ...o, ...fields };
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) {
      const y = walk(x, depth + 1);
      if (y !== x) changed = true;
      out[k] = y;
    }
    return changed ? out : v;
  };
  for (const q of qc.getQueryCache().getAll()) {
    const before = q.state.data;
    if (before === undefined) continue;
    const after = walk(before, 0);
    if (after !== before) {
      touched.push([q.queryKey, before]);
      qc.setQueryData(q.queryKey, after);
    }
  }
  return touched;
}

/** Show a change before the server answers, for the changes we can predict. Returns what to put back if it fails. */
function predict(qc: QueryClient, v: Change) {
  const method = (v.method ?? 'POST').toUpperCase();
  const body = (v.body && typeof v.body === 'object' ? v.body : {}) as Record<string, unknown>;
  let m: RegExpMatchArray | null;
  if (method === 'PATCH' && (m = v.path.match(/^\/api\/tasks\/([^/?]+)$/))) {
    const fields = Object.fromEntries(Object.entries(body).filter(([k]) => TASK_FIELDS.includes(k)));
    return patchCached(qc, m[1], fields, (o) => 'status' in o);
  }
  if (method === 'PATCH' && (m = v.path.match(/^\/api\/list-items\/([^/?]+)$/))) {
    return patchCached(qc, m[1], body, (o) => 'done' in o || 'title' in o);
  }
  if (method === 'PUT' && (m = v.path.match(/^\/api\/habits\/([^/?]+)\/log$/)) && typeof body.value === 'number') {
    return patchCached(qc, m[1], { today: body.value }, (o) => 'target' in o && 'today' in o);
  }
  if (method === 'PUT' && v.path === '/api/areas/order' && Array.isArray(body.ids)) {
    // Dragged into a new order: show it at once.
    const before = qc.getQueryData<{ id: string }[]>(['/api/areas']);
    if (before) {
      const ids = body.ids as string[];
      const at = (id: string) => (ids.indexOf(id) < 0 ? ids.length : ids.indexOf(id));
      qc.setQueryData(['/api/areas'], [...before].sort((a, b) => at(a.id) - at(b.id)));
      return [[['/api/areas'], before]] as [readonly unknown[], unknown][];
    }
  }
  if ((method === 'PATCH' || method === 'PUT') && v.path === '/api/settings') {
    const before = qc.getQueryData(['/api/settings']);
    if (before && typeof before === 'object') {
      qc.setQueryData(['/api/settings'], { ...(before as object), ...body });
      return [[['/api/settings'], before]] as [readonly unknown[], unknown][];
    }
  }
  return [];
}

export function useAct() {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: Change) => api(v.path, { method: v.method ?? 'POST', body: v.body }),
    onMutate: (v) => ({ undo: v.predict === false ? [] : predict(qc, v) }),
    onError: (_e, _v, ctx) => {
      for (const [key, data] of ctx?.undo ?? []) qc.setQueryData(key, data);
    },
    // Not returned on purpose: callers should never wait for the refresh.
    onSettled: () => {
      scheduleRefresh();
    },
  });
  return m.mutateAsync;
}

/** Drop an item from every cached list so it disappears at once, before the server confirms. */
function forgetItem(qc: QueryClient, id: string) {
  const prune = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.filter((x) => !(x && typeof x === 'object' && (x as { id?: unknown }).id === id)).map(prune);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, prune(x)]));
    return v;
  };
  for (const q of qc.getQueryCache().getAll()) {
    if (q.state.data !== undefined) qc.setQueryData(q.queryKey, prune(q.state.data));
  }
}

/**
 * Deletes something by id, with Undo. It leaves every list on screen right away, and the
 * delete is sent after five seconds (or at once if the app goes to the background). Undo
 * brings it back. If the server refuses, the refresh brings it back and the promise rejects.
 */
export function useRemove() {
  const qc = useQueryClient();
  const ui = useUI();
  return useCallback(
    (path: string, id: string, label = 'Deleted') =>
      new Promise<void>((resolve, reject) => {
        forgetItem(qc, id);
        let settled = false;
        const commit = async () => {
          if (settled) return;
          settled = true;
          document.removeEventListener('visibilitychange', onHide);
          try {
            await api(path, { method: 'DELETE' });
            resolve();
          } catch (e) {
            reject(e);
          } finally {
            scheduleRefresh();
          }
        };
        const onHide = () => document.visibilityState === 'hidden' && void commit();
        document.addEventListener('visibilitychange', onHide);
        const timer = window.setTimeout(() => void commit(), 5000);
        ui.toast(label, {
          label: 'Undo',
          run: () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onHide);
            scheduleRefresh(0);
            resolve();
          },
        });
      }),
    [qc, ui],
  );
}

export const patchItem = (item: Pick<Item, 'id'>, body: Record<string, unknown>) => ({
  path: `/api/tasks/${item.id}`,
  method: 'PATCH',
  body,
});
