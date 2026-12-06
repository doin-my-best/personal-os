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

/** Any change refreshes everything: the data set is small and it keeps every screen consistent. */
export function useAct() {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (v: { path: string; method?: string; body?: unknown }) => api(v.path, { method: v.method ?? 'POST', body: v.body }),
    onSettled: () => qc.invalidateQueries(),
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
            void qc.invalidateQueries();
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
            void qc.invalidateQueries();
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
