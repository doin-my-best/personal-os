import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const AREAS = ['work', 'home', 'family', 'health', 'personal'] as const;
export type Area = (typeof AREAS)[number];
export const AREA_LABEL: Record<Area, string> = { work: 'Work', home: 'Home', family: 'Family', health: 'Health', personal: 'Personal' };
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

export const taskLabel = (t: { number: string | null; title: string }) => (t.number ? `${t.number} ${t.title}` : t.title);

export type Habit = {
  id: string;
  name: string;
  kind: 'check' | 'count';
  target: number;
  archived: boolean;
  sort: number;
  today: number;
  week: { date: string; value: number }[];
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

export type TodayData = {
  date: string;
  items: Item[];
  waiting: Item[];
  done: Item[];
  meetings: Meeting[];
  daily: { id: string | null; body: string };
  habits: Habit[];
  counts: { inbox: number; review: number };
};

export class AuthError extends Error {}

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

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const sep = path.includes('?') ? '&' : '?';
  const url = path.startsWith('/api/auth') ? path : `${path}${sep}date=${today()}`;
  const res = await fetch(url, {
    method: opts.method ?? 'GET',
    credentials: 'same-origin',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) throw new AuthError('Not signed in');
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      retry: (n, e) => !(e instanceof AuthError) && n < 2,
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

export const patchItem = (item: Pick<Item, 'id'>, body: Record<string, unknown>) => ({
  path: `/api/tasks/${item.id}`,
  method: 'PATCH',
  body,
});
