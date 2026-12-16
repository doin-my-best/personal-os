/* Settings › Organize › Tasks: how tasks behave, shared by the app and the server. */

export type TaskStatus = { id: string; label: string; color: string; done: boolean };

export type TaskOptions = {
  /** Sub-tasks inside a task (the Sub-tasks section and "Part of"). */
  subtasks: boolean;
  priority: boolean;
  repeat: boolean;
  /** Your own status labels on tasks. */
  statuses: boolean;
  statusList: TaskStatus[];
  /** Where a new task with no date in its words lands. */
  newTaskDate: 'none' | 'today';
  /** How many open tasks on Today count as a full day (the nudge and the fold); 0 turns both off. */
  fullDay: number;
};

export const STATUS_MAX = 10;
export const STATUS_LABEL_MAX = 20;
export const STATUS_COLORS = ['#8A8F98', '#3E5FCB', '#C08A1E', '#B4532A', '#7A4FB5', '#2C8C99', '#B8336A', '#2F7D32'];

export const DEFAULT_STATUSES: TaskStatus[] = [
  { id: 'pending', label: 'Pending', color: '#8A8F98', done: false },
  { id: 'waiting', label: 'Waiting', color: '#C08A1E', done: false },
  { id: 'complete', label: 'Complete', color: '#2F7D32', done: true },
];

export const DEFAULT_TASK_OPTIONS: TaskOptions = {
  subtasks: true,
  priority: true,
  repeat: true,
  statuses: false,
  statusList: DEFAULT_STATUSES,
  newTaskDate: 'none',
  fullDay: 8,
};

/** Stored options, filled in with defaults for anything missing. */
export function taskOptions(saved: Partial<TaskOptions> | null | undefined): TaskOptions {
  const o = { ...DEFAULT_TASK_OPTIONS, ...(saved ?? {}) };
  if (!o.statusList?.length) o.statusList = DEFAULT_STATUSES;
  return o;
}

/** The first done label is where checking a task off lands; the first open one is where reopening lands. */
export const defaultDone = (list: TaskStatus[]) => list.find((s) => s.done) ?? null;
export const defaultOpen = (list: TaskStatus[]) => list.find((s) => !s.done) ?? null;

/** A task's status label: the one it carries, or (none yet, or one since removed) where it would be. */
export const statusOf = (task: { stage?: string | null; status: string }, list: TaskStatus[]) =>
  list.find((x) => x.id === task.stage) ?? (task.status === 'done' ? defaultDone(list) : defaultOpen(list));
