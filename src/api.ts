import { fmtHHMM, is24 } from './lib/clock';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { useUI } from './ui';
import { createOutbox, type OutboxEntry, type Verdict } from './lib/outbox';
import { parseCapture } from '../server/lib/capture';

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
  /** Optional: when to start working toward the due date. From then until it's due, it shows on Today. */
  startDate?: string | null;
  /** HH:MM, or null when the task has no set time. */
  dueTime: string | null;
  flagged: boolean;
  area: Area | null;
  parentId: string | null;
  parentNumber: string | null;
  parentTitle: string | null;
  /** A step's area comes from the task it belongs to. */
  parentArea?: string | null;
  subOpen: number;
  subTotal: number;
  recurrence: string | null;
  /** Your status label's id, when statuses are on. */
  stage?: string | null;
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
  /** How it's gone: this month, the last six months (oldest first), and every day ever met. */
  summary?: { month: HabitMonth; months: HabitMonth[]; allTime: number };
};

/** Of the days a habit was scheduled in a month (since it began), how many met the goal. */
export type HabitMonth = { month: string; done: number; scheduled: number };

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
/** "3 PM", "9:30 AM" (or "15:00") from HH:MM. */
export const clockLabel = (t: string | null | undefined): string => fmtHHMM(t);

/* ---------- Date format, set in Settings › Dates and times; remembered on the device so the first paint matches ---------- */

export type DateFormat = 'short' | 'us' | 'eu' | 'iso';
let dateFmt: DateFormat = (() => {
  try {
    const v = localStorage.getItem('pos-datefmt');
    return v === 'us' || v === 'eu' || v === 'iso' ? v : 'short';
  } catch {
    return 'short';
  }
})();
export const dateFormat = () => dateFmt;
export function setDateFormat(v: DateFormat) {
  dateFmt = v;
  try {
    localStorage.setItem('pos-datefmt', v);
  } catch {
    /* private mode */
  }
}

/**
 * A date written out in your format, never with the month spelled in full: "Dec 18", "12/18", "18/12", or
 * "2026-12-18". The year shows when it isn't this year (ISO always has it). `weekday` adds "Wed, " in front.
 */
export function fmtDay(s: string, { weekday = false, base = today() }: { weekday?: boolean; base?: string } = {}): string {
  const d = parseDate(s);
  const other = d.getFullYear() !== parseDate(base).getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const yy = String(d.getFullYear()).slice(2);
  const body =
    dateFmt === 'iso'
      ? s
      : dateFmt === 'us'
        ? `${m}/${day}${other ? `/${yy}` : ''}`
        : dateFmt === 'eu'
          ? `${day}/${m}${other ? `/${yy}` : ''}`
          : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(other ? { year: 'numeric' } : {}) });
  return weekday ? `${d.toLocaleDateString(undefined, { weekday: 'short' })}, ${body}` : body;
}

export function friendlyDate(s: string | null, base = today()): string {
  if (!s) return '';
  if (s === base) return 'Today';
  if (s === addDays(base, 1)) return 'Tomorrow';
  if (s === addDays(base, -1)) return 'Yesterday';
  const d = parseDate(s);
  const diff = (d.getTime() - parseDate(base).getTime()) / 86_400_000;
  if (diff > 0 && diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return fmtDay(s, { base });
}
/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string) => Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
/** "Due Friday · 3 days left" for a task you're working toward; null for anything else. */
export function workingLabel(t: { startDate?: string | null; dueDate: string | null }, base = today()): string | null {
  if (!t.startDate || !t.dueDate || t.startDate > base || t.dueDate <= base) return null;
  const left = daysBetween(base, t.dueDate);
  const when = friendlyDate(t.dueDate, base);
  return `Due ${when === 'Tomorrow' ? 'tomorrow' : when} · ${left === 1 ? '1 day left' : `${left} days left`}`;
}
/** "3:30" with no AM or PM (for a range like "3:30 to 4:30 PM"); 24 hour shows "15:30". */
export function formatTime(t: string | null) {
  if (!t) return '';
  if (is24()) return fmtHHMM(t);
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
}
export const formatTimeFull = (t: string | null) => fmtHHMM(t);

/* ---------- fetch ---------- */

/** Where the app lives, without the trailing slash ("/os"). */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  // A read waits (briefly) for changes still on their way, so it never brings back a list without them.
  if ((opts.method ?? 'GET') === 'GET' && outbox.size()) await Promise.race([outbox.drained(), new Promise((r) => setTimeout(r, 8000))]);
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

/* ---------- The outbox: changes wait out a bad signal ---------- */

const OUTBOX_KEY = 'pos-outbox';
/** Network trouble is worth another try; the server saying no is not. */
function classify(e: unknown): Verdict {
  if (e instanceof AuthError) return 'pause';
  if (e instanceof HttpError) return [408, 429, 502, 503, 504].includes(e.status) ? 'retry' : 'fail';
  // fetch throws a TypeError when there's no connection at all.
  return 'retry';
}

/*
 * Whose changes are these? Waiting changes only go out once we know who's signed in on this device. If it's a
 * different account from last time, the old account's leftovers (its saved screens and unsent changes) are
 * dropped instead of landing in the new one.
 */
const ACCOUNT_KEY = 'pos-account';
let accountSettled: () => void = () => {};
const accountReady = new Promise<void>((r) => (accountSettled = r));

/** Called with each sign-in check. Returns true when this device just changed hands. */
export function settleAccount(account: string | null | undefined): boolean {
  if (!account) return false;
  let changed = false;
  try {
    const before = localStorage.getItem(ACCOUNT_KEY);
    changed = !!before && before !== account;
    if (changed) clearOutbox();
    localStorage.setItem(ACCOUNT_KEY, account);
  } catch {
    /* storage unavailable: nothing saved to mix up */
  }
  accountSettled();
  return changed;
}

const savingListeners = new Set<() => void>();
export const outbox = createOutbox({
  send: async (e: OutboxEntry) => {
    await accountReady;
    return api(e.path, { method: e.method, body: e.body });
  },
  classify,
  load: () => {
    try {
      return JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]');
    } catch {
      return [];
    }
  },
  save: (entries) => {
    if (entries.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(entries));
    else localStorage.removeItem(OUTBOX_KEY);
  },
  onChange: () => {
    for (const l of savingListeners) l();
    // Everything's sent: now the refresh that was waiting can run.
    if (!outbox.size() && refreshWanted) scheduleRefresh(0);
  },
  // A change nobody's waiting on any more (say, from before the app was closed) that couldn't be saved.
  onGiveUp: () => window.dispatchEvent(new CustomEvent('dmb:save-failed')),
});

/** Forget anything still waiting to be sent (signing out, or starting fresh). Call it before clearing storage. */
export function clearOutbox() {
  outbox.clear();
  try {
    localStorage.removeItem(OUTBOX_KEY);
  } catch {
    /* storage unavailable */
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => outbox.nudge());
  // Anything left from last time goes out now.
  window.setTimeout(() => outbox.nudge(), 0);
  window.addEventListener('focus', () => outbox.nudge());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && outbox.nudge());
}

/** True when a change has been waiting more than ten seconds: time for a quiet "Saving…". */
export function useSaving() {
  return useSyncExternalStore(
    (cb) => {
      savingListeners.add(cb);
      const t = window.setInterval(cb, 1000);
      return () => {
        savingListeners.delete(cb);
        window.clearInterval(t);
      };
    },
    () => {
      const at = outbox.oldest();
      return at !== null && Date.now() - at > 10_000;
    },
  );
}

/** A new id, made here so something new can show (and be edited) before the server has it. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  const b = (globalThis.crypto as Crypto).getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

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
let refreshWanted = false;

/**
 * Refresh every list in the background, once, shortly after the last change (several changes share one refresh).
 * While changes are still on their way, it waits for them, so a refresh never undoes what's on screen.
 */
export function scheduleRefresh(delay = 150) {
  window.clearTimeout(refreshTimer);
  const wait = Math.max(delay, refreshNotBefore - Date.now());
  refreshTimer = window.setTimeout(() => {
    if (outbox.size()) {
      refreshWanted = true;
      return;
    }
    refreshWanted = false;
    // Settings-like answers only change when a settings-like thing did; everything else refreshes.
    const touchedSettings = [...changedPaths].some((p) => SETTINGS_CHANGE.test(p)) || changedPaths.size === 0;
    changedPaths.clear();
    void queryClient.invalidateQueries({
      predicate: (q) => q.queryKey[0] !== 'auth' && (touchedSettings || !SETTINGS_KEYS.has(String(q.queryKey[0]))),
    });
  }, wait);
}

/** What's changed since the last refresh, so it can skip the answers those changes can't affect. */
const changedPaths = new Set<string>();
/** Slow-moving answers: your settings, connected calendars, plan, and account. */
const SETTINGS_KEYS = new Set(['/api/settings', '/api/calendars', '/api/plan', '/api/recap/settings', '/api/auth/account', '/api/push']);
/** Changes that can touch those. Anything not obviously a task, note, or the like counts, to be safe. */
const SETTINGS_CHANGE = /^\/api\/(settings|calendars|billing|plan|account|auth|areas|data|recap|push|getting-started|collection|onboarding|daybreak)/;

/** Hold the background refresh for a moment, e.g. while a finished row plays its celebration before tucking away. */
export function holdRefresh(ms: number) {
  refreshNotBefore = Math.max(refreshNotBefore, Date.now() + ms);
}

/** A change to send. `predict: false` skips the instant edit of cached copies (the caller shows its own state). */
type Change = { path: string; method?: string; body?: unknown; predict?: boolean };

/** Fields a change can safely copy straight into cached copies of the same thing. */
const TASK_FIELDS = ['status', 'dueDate', 'startDate', 'dueTime', 'title', 'area', 'flagged', 'notes', 'waitingOn', 'recurrence'];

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

type Undo = [readonly unknown[], unknown][];

/** Change cached data query by query; `fn` returns the new data, or undefined to leave a query alone. */
function editCaches(qc: QueryClient, fn: (key: readonly unknown[], data: any) => unknown): Undo {
  const undo: Undo = [];
  for (const q of qc.getQueryCache().getAll()) {
    const before = q.state.data;
    if (before === undefined) continue;
    const after = fn(q.queryKey, before);
    if (after !== undefined && after !== before) {
      undo.push([q.queryKey, before]);
      qc.setQueryData(q.queryKey, after);
    }
  }
  return undo;
}

const has = (arr: unknown, id: string) => Array.isArray(arr) && arr.some((x) => x && (x as { id?: string }).id === id);
const keyText = (key: readonly unknown[]) => (typeof key[0] === 'string' ? key[0] : '');

/** Paths that make something new: these get an id from the app and show up at once. */
const CREATE = /^\/api\/(tasks|events|notes|people|habits|lists|lists\/[^/?]+\/items|capture|areas)$/;

/** A new task as lists show it, from what was sent. */
function taskFrom(b: Record<string, any>): TaskItem {
  return {
    type: 'task',
    id: b.id,
    number: null,
    title: String(b.title ?? ''),
    status: (b.status as Status) ?? 'open',
    dueDate: b.dueDate ?? null,
    dueTime: b.dueDate ? (b.dueTime ?? null) : null,
    flagged: !!b.flagged,
    area: b.parentId ? null : (b.area ?? null),
    parentId: b.parentId ?? null,
    parentNumber: null,
    parentTitle: null,
    subOpen: 0,
    subTotal: 0,
    recurrence: b.recurrence ?? null,
    body: b.body ?? '',
    completedAt: null,
  };
}

/** Put a new task wherever it belongs on screen: Today, its area's card, its parent's steps, and Upcoming. */
function placeTask(qc: QueryClient, t: TaskItem): Undo {
  const day = today();
  const undo = editCaches(qc, (key, data) => {
    const k = key[0];
    if (k === 'today' && !t.parentId && t.dueDate === key[1] && data?.items && !has(data.items, t.id)) return { ...data, items: [...data.items, t] };
    if (k === 'actions' && !t.parentId && (t.area ?? 'none') === key[1] && data?.tasks && !has(data.tasks, t.id)) return { ...data, tasks: [...data.tasks, t] };
    if (k === 'task' && t.parentId && key[1] === t.parentId && data?.subtasks && !has(data.subtasks, t.id)) return { ...data, subtasks: [...data.subtasks, t] };
    if (k === 'upcoming' && !t.parentId && t.dueDate && t.dueDate > day && Array.isArray(data) && !has(data, t.id))
      return [...data, t].sort((a: TaskItem, b: TaskItem) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
    if (k === '/api/areas' && !t.parentId && t.area && Array.isArray(data)) return data.map((a: AreaInfo) => (a.id === t.area ? { ...a, open: a.open + 1 } : a));
    return undefined;
  });
  // Its own page (the drawer) is ready at once, so steps can be added before the save lands.
  if (qc.getQueryData(['task', t.id]) === undefined) {
    qc.setQueryData(['task', t.id], { task: t, subtasks: [], notes: [] } satisfies TaskDetailData);
    undo.push([['task', t.id], undefined]);
  }
  // A step counts toward its parent's "2 of 5".
  if (t.parentId) undo.push(...patchCachedBy(qc, t.parentId, (o) => ('subTotal' in o ? { subOpen: Number(o.subOpen) + 1, subTotal: Number(o.subTotal) + 1 } : null)));
  return undo;
}

/** Like patchCached, but the new fields depend on the object being changed (null leaves it alone). */
function patchCachedBy(qc: QueryClient, id: string, fields: (o: Record<string, unknown>) => Record<string, unknown> | null) {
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
    if (o.id === id) {
      const f = fields(o);
      return f ? { ...o, ...f } : o;
    }
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) {
      const y = walk(x, depth + 1);
      if (y !== x) changed = true;
      out[k] = y;
    }
    return changed ? out : v;
  };
  return editCaches(qc, (_key, data) => walk(data, 0));
}

/** A list item (Groceries, or a hobby list) shows on its list at once. */
function placeListItem(qc: QueryClient, item: { id: string; title: string; done: boolean; listId: string }): Undo {
  return editCaches(qc, (key, data) => {
    if (!keyText(key).startsWith('/api/lists') || !Array.isArray(data)) return undefined;
    if (!data.some((l: { id: string }) => l.id === item.listId)) return undefined;
    return data.map((l: { id: string; items: unknown[] }) => (l.id === item.listId && !has(l.items, item.id) ? { ...l, items: [...(l.items ?? []), item] } : l));
  });
}

/** Our own events with no area take this color (matches the server). */
const OWN_COLOR = '#1F6F5C';

function hmToIso(date: string, time: string) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).toISOString();
}

/** A new event (one that doesn't repeat) shows on the calendar, Today, and Upcoming at once. */
function placeEvent(qc: QueryClient, b: Record<string, any>): Undo {
  if (b.recurrence || !b.date) return [];
  const areas = qc.getQueryData<AreaInfo[]>(['/api/areas']);
  const color = (b.area && areas?.find((a) => a.id === b.area)?.color) || OWN_COLOR;
  const allDay = !b.startTime;
  const start = allDay ? b.date : hmToIso(b.date, b.startTime);
  const end = allDay ? addDays(b.endDate ?? b.date, 1) : b.endTime && b.endTime !== b.startTime ? hmToIso(b.endDate ?? b.date, b.endTime) : start;
  const people = qc.getQueryData<{ id: string; name: string }[]>(['/api/people']) ?? [];
  const o: Occurrence = {
    id: b.id,
    source: 'own',
    eventId: b.id,
    calendarId: 'own',
    calendar: 'Your calendar',
    color,
    title: String(b.title ?? ''),
    start,
    end,
    allDay,
    location: b.location ?? null,
    area: b.area ?? null,
    recurrence: null,
    people: ((b.personIds as string[] | undefined) ?? []).map((id) => ({ id, name: people.find((p) => p.id === id)?.name ?? '' })),
  };
  const byStart = (x: Occurrence, y: Occurrence) => x.start.localeCompare(y.start);
  return editCaches(qc, (key, data) => {
    const k = key[0];
    if (!data?.events || has(data.events, o.id)) return undefined;
    const inRange =
      (k === 'events-range' && b.date >= String(key[1]) && b.date <= String(key[2])) ||
      (k === 'today' && b.date === key[1]) ||
      (k === 'widget-upcoming' && b.date >= String(key[1]));
    return inRange ? { ...data, events: [...data.events, o].sort(byStart) } : undefined;
  });
}

/** A new thing's own page has something to show at once (it opens right after you add it). */
function seed(qc: QueryClient, key: readonly unknown[], data: unknown): Undo {
  if (qc.getQueryData(key) !== undefined) return [];
  qc.setQueryData(key, data);
  return [[key, undefined]];
}

const noteSeed = (b: Record<string, any>, title: string, kind: string) => ({
  note: {
    id: b.id,
    kind,
    title,
    body: b.body ?? '',
    date: b.date ?? b.meetingDate ?? null,
    startTime: b.startTime ?? null,
    endTime: b.endTime ?? null,
    taskId: b.taskId ?? null,
    area: b.area ?? null,
  },
  people: [],
  task: null,
  backlinks: [],
});

/** A new person as the server will return it: the display name made from first and last. */
function personFrom(b: Record<string, any>) {
  const name = [b.firstName ?? b.name ?? '', b.lastName ?? ''].map((x: string) => x.trim()).filter(Boolean).join(' ');
  return {
    body: '',
    birthday: null,
    title: null,
    lastName: null,
    fields: {},
    keepInTouchWeeks: null,
    lastCaughtUp: null,
    ...b,
    company: b.company ?? b.organization ?? null,
    name,
  };
}

/** Show a new thing before the server has it. `b` already carries the id the app made. */
function predictCreate(qc: QueryClient, path: string, b: Record<string, any>): Undo {
  const undo = predictCreateLists(qc, path, b);
  if (path === '/api/people')
    undo.push(...seed(qc, [`/api/people/${b.id}`], { person: personFrom(b), events: [], meetings: [], backlinks: [] }));
  if (path === '/api/events')
    undo.push(
      ...seed(qc, [`/api/events/${b.id}`], {
        event: {
          id: b.id,
          title: String(b.title ?? ''),
          date: b.date,
          endDate: b.endDate ?? null,
          startTime: b.startTime ?? null,
          endTime: b.endTime ?? null,
          location: b.location ?? null,
          area: b.area ?? null,
          recurrence: b.recurrence ?? null,
          until: b.until ?? null,
          body: b.body ?? '',
        },
        people: [],
        backlinks: [],
      }),
    );
  if (path === '/api/notes') undo.push(...seed(qc, [`/api/notes/${b.id}`], noteSeed(b, String(b.title ?? ''), b.kind ?? 'note')));
  if (path === '/api/capture' && (b.kind === 'note' || b.kind === 'meeting')) undo.push(...seed(qc, [`/api/notes/${b.id}`], noteSeed(b, String(b.text ?? ''), b.kind)));
  return undo;
}

function predictCreateLists(qc: QueryClient, path: string, b: Record<string, any>): Undo {
  if (path === '/api/tasks') return placeTask(qc, taskFrom(b));
  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/api\/lists\/([^/?]+)\/items$/))) return placeListItem(qc, { id: b.id, title: String(b.title ?? '').trim(), done: false, listId: m[1] });
  if (path === '/api/lists')
    return editCaches(qc, (key, data) => {
      const k = keyText(key);
      if (!k.startsWith('/api/lists') || !Array.isArray(data) || has(data, b.id)) return undefined;
      if (k.includes('section=') && !k.includes(`section=${b.section}`)) return undefined;
      return [...data, { id: b.id, name: b.name, section: b.section, items: [] }];
    });
  if (path === '/api/people')
    return editCaches(qc, (key, data) =>
      key[0] === '/api/people' && Array.isArray(data) && !has(data, b.id)
        ? [...data, personFrom(b)].sort((x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }))
        : undefined,
    );
  if (path === '/api/habits') {
    const d = today();
    const weekday = 1 << new Date().getDay();
    const h: Habit = {
      kind: 'check',
      target: 1,
      unit: '',
      days: 127,
      area: null,
      note: '',
      archived: false,
      sort: 0,
      ...(b as Partial<Habit>),
      id: b.id,
      name: String(b.name ?? ''),
      today: 0,
      scheduledToday: true,
      week: [],
      streak: { current: 0, best: 0, atRisk: false },
      history: [],
    };
    h.scheduledToday = (h.days & weekday) !== 0;
    return editCaches(qc, (key, data) => {
      if (key[0] === 'habits-settings' && Array.isArray(data) && !has(data, h.id)) return [...data, h];
      if (key[0] === 'today' && key[1] === d && Array.isArray(data?.habits) && h.scheduledToday && !has(data.habits, h.id)) return { ...data, habits: [...data.habits, h] };
      return undefined;
    });
  }
  if (path === '/api/events') return placeEvent(qc, b);
  if (path === '/api/notes') {
    const kind = b.kind ?? 'note';
    const row = { id: b.id, kind, title: b.title ?? '', date: b.date ?? null, startTime: b.startTime ?? null, area: b.area ?? null, updatedAt: new Date().toISOString(), snippet: '' };
    return editCaches(qc, (key, data) => {
      const k = keyText(key);
      if (!k.startsWith('/api/notes?') || !Array.isArray(data?.items) || has(data.items, row.id)) return undefined;
      if (k.includes('kind=') && !k.includes(`kind=${kind}`)) return undefined;
      if (k.includes('area=') && !k.includes(`area=${row.area}`)) return undefined;
      return { ...data, items: [row, ...data.items] };
    });
  }
  if (path === '/api/areas') {
    // The server picks an area's id from its name, so this stand-in is replaced on the next refresh.
    return editCaches(qc, (key, data) =>
      key[0] === '/api/areas' && Array.isArray(data) && !data.some((a: AreaInfo) => a.name.toLowerCase() === String(b.name).toLowerCase())
        ? [...data, { id: `new-${b.id}`, name: b.name, icon: b.icon ?? 'folder', color: b.color ?? '#6B7280', sort: data.length, numbered: false, open: 0, notes: 0 }]
        : undefined,
    );
  }
  if (path === '/api/capture') return predictCapture(qc, b);
  return [];
}

/** The plus button's quick capture: read it the way the server will, and show the result at once. */
function predictCapture(qc: QueryClient, b: Record<string, any>): Undo {
  if (b.kind === 'jot' || b.kind === 'note' || b.kind === 'meeting') return [];
  const areas = qc.getQueryData<AreaInfo[]>(['/api/areas']) ?? [];
  const parsed = parseCapture(String(b.text ?? ''), today(), areas);
  if (parsed.kind === 'list') {
    const lists = qc.getQueryData<{ id: string; name: string }[]>(['/api/lists']) ?? qc.getQueryData<{ id: string; name: string }[]>(['/api/lists?section=home']) ?? [];
    const l = lists.find((x) => x.name === parsed.list);
    return l ? placeListItem(qc, { id: b.id, title: parsed.title, done: false, listId: l.id }) : [];
  }
  if (parsed.kind !== 'task') return [];
  return placeTask(
    qc,
    taskFrom({
      id: b.id,
      title: parsed.title,
      parentId: b.parentId ?? null,
      area: b.area !== undefined ? b.area : parsed.area,
      dueDate: b.dueDate !== undefined ? b.dueDate : parsed.dueDate,
      dueTime: parsed.dueTime,
      flagged: parsed.flagged,
    }),
  );
}

/** Show a change before the server answers, for the changes we can predict. Returns what to put back if it fails. */
function predict(qc: QueryClient, v: Change) {
  const method = (v.method ?? 'POST').toUpperCase();
  const body = (v.body && typeof v.body === 'object' ? v.body : {}) as Record<string, unknown>;
  let m: RegExpMatchArray | null;
  if (method === 'POST' && CREATE.test(v.path) && typeof body.id === 'string') return predictCreate(qc, v.path, body);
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

/** A create gets an id from the app (unless it brought one), so it can show and be edited at once. */
function withId(v: Change): Change {
  const method = (v.method ?? 'POST').toUpperCase();
  if (method !== 'POST' || !CREATE.test(v.path)) return v;
  const body = (v.body && typeof v.body === 'object' ? v.body : {}) as Record<string, unknown>;
  return typeof body.id === 'string' ? v : { ...v, body: { ...body, id: newId() } };
}

/**
 * Send a change. It shows on screen at once (where it can be predicted), then joins the outbox, which sends
 * changes in order and keeps trying through a bad signal. The promise resolves with the server's answer, and
 * rejects only if the server refuses it (the screen is put back).
 */
export function useAct() {
  const qc = useQueryClient();
  const m = useMutation({
    // Changes queue in the outbox, which retries on its own, so the mutation itself never retries.
    networkMode: 'always',
    retry: false,
    mutationFn: (v: Change) => {
      changedPaths.add(v.path);
      return outbox.push({ path: v.path, method: v.method ?? 'POST', body: v.body }) as Promise<any>;
    },
    onMutate: async (v) => {
      // A read already on its way could land after this and wipe it out; stop those first (the refresh redoes them).
      if (v.predict !== false) await qc.cancelQueries({ predicate: (q) => q.queryKey[0] !== 'auth' && q.state.fetchStatus === 'fetching' });
      return { undo: v.predict === false ? [] : predict(qc, v) };
    },
    onError: (_e, _v, ctx) => {
      for (const [key, data] of ctx?.undo ?? []) qc.setQueryData(key, data);
    },
    // Not returned on purpose: callers should never wait for the refresh.
    onSettled: () => {
      scheduleRefresh();
    },
  });
  const send = m.mutateAsync;
  return useCallback((v: Change) => send(withId(v)), [send]);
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
            await outbox.push({ path, method: 'DELETE' });
            resolve();
          } catch (e) {
            reject(e);
          } finally {
            scheduleRefresh();
          }
        };
        const onHide = () => document.visibilityState === 'hidden' && void commit();
        document.addEventListener('visibilitychange', onHide);
        // Held as long as the Undo is on screen.
        const timer = window.setTimeout(() => void commit(), 12000);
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

/** Deletes several at once, held back as long as their one Undo is on screen (like useRemove). */
export function useRemoveMany() {
  const qc = useQueryClient();
  const ui = useUI();
  return useCallback(
    (paths: { path: string; id: string }[], label: string) => {
      for (const p of paths) forgetItem(qc, p.id);
      let settled = false;
      const commit = async () => {
        if (settled) return;
        settled = true;
        document.removeEventListener('visibilitychange', onHide);
        try {
          await Promise.all(paths.map((p) => outbox.push({ path: p.path, method: 'DELETE' })));
        } finally {
          scheduleRefresh();
        }
      };
      const onHide = () => document.visibilityState === 'hidden' && void commit();
      document.addEventListener('visibilitychange', onHide);
      const timer = window.setTimeout(() => void commit(), 12000);
      ui.toast(label, {
        label: 'Undo',
        run: () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          document.removeEventListener('visibilitychange', onHide);
          scheduleRefresh(0);
        },
      });
    },
    [qc, ui],
  );
}

export const patchItem = (item: Pick<Item, 'id'>, body: Record<string, unknown>) => ({
  path: `/api/tasks/${item.id}`,
  method: 'PATCH',
  body,
});
