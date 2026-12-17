import { instant } from '../lib/events.js';
import { and, asc, desc, eq, getTableColumns, gt, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { db } from '../db/client.js';
import { already, clientId } from '../lib/clientId.js';
import { STATUSES, habitLogs, habits, meetingPeople, notes, people, tasks } from '../db/schema.js';
import { appTz, addDays, clientDate, isDate } from '../lib/dates.js';
import { relabelMentions } from '../lib/links.js';
import { byStart, ownOccurrences, touchesDay } from '../lib/events.js';
import { requireArea } from '../lib/areas.js';
import { dailyTemplate } from '../lib/daily.js';
import { habitViews } from '../lib/habits.js';
import { isValidRule, nextOccurrence } from '../lib/recurrence.js';
import { getSetting } from '../lib/settings.js';
import { defaultDone, defaultOpen, taskOptions } from '../../src/lib/taskOptions.js';

export const items = new Hono();

const dateStr = z.string().refine(isDate, 'Use YYYY-MM-DD');
const area = z.string().trim().min(1).max(60);
const status = z.enum(STATUSES);
const rule = z.string().refine(isValidRule, 'Unknown repeat rule');

/* ---------- shape ---------- */

const parent = alias(tasks, 'parent');
const subOpen = sql<number>`(select count(*)::int from tasks s where s.parent_id = ${tasks.id} and s.status in ('open', 'waiting'))`;
const subTotal = sql<number>`(select count(*)::int from tasks s where s.parent_id = ${tasks.id} and s.status <> 'dropped')`;
const cols = {
  ...getTableColumns(tasks),
  parentNumber: parent.number,
  parentTitle: parent.title,
  parentArea: parent.area,
  subOpen,
  subTotal,
};

type Row = typeof tasks.$inferSelect & {
  parentNumber: string | null;
  parentTitle: string | null;
  parentArea: string | null;
  subOpen: number;
  subTotal: number;
};

export function taskItem(r: Row) {
  const { parentArea, area: own, ...rest } = r;
  return { type: 'task' as const, ...rest, area: own ?? parentArea ?? null };
}

export const selectTasks = () => db.select(cols).from(tasks).leftJoin(parent, eq(tasks.parentId, parent.id));

const bySort = (a: Row, b: Row) =>
  Number(b.flagged) - Number(a.flagged) ||
  Number(!!b.number) - Number(!!a.number) ||
  a.sort - b.sort ||
  +new Date(a.createdAt) - +new Date(b.createdAt);

/**
 * Manual order: lists you can drag (Today's tasks, Waiting, an area's open tasks, sub-tasks) go by
 * `sort` first. 0 means "never placed", and those come after placed ones in the default order
 * above, so nothing moves until you drag something. Date-driven lists (Upcoming, Review, Inbox,
 * Done) keep their date order.
 */
const placed = (r: Row) => (r.sort > 0 ? r.sort : Number.POSITIVE_INFINITY);
const byManual = (a: Row, b: Row) => {
  const d = placed(a) - placed(b);
  return Number.isNaN(d) || d === 0 ? bySort(a, b) : d;
};

const completedOn = (d: string) => sql`(${tasks.completedAt} at time zone ${appTz()})::date = ${d}::date`;
const topLevel = isNull(tasks.parentId);
/** Open actions whose day has passed. They leave Today and wait in Catch up. */
const carriedOver = (d: string) => and(eq(tasks.status, 'open'), lt(tasks.dueDate, d));

async function counts(d: string) {
  const [inbox] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(eq(tasks.status, 'open'), isNull(tasks.area), topLevel));
  const [carried] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(carriedOver(d));
  // `review` is the old name for the same count, kept for older clients.
  return { inbox: inbox.n, catchup: carried.n, review: carried.n };
}

/* ---------- Today ---------- */

items.get('/counts', async (c) => c.json(await counts(clientDate(c.req.query('date')))));

items.get('/today', async (c) => {
  const d = clientDate(c.req.query('date'));
  // Everything Today needs, asked for at once rather than one after another: on a database across a network,
  // each round trip adds up.
  const [dueRows, waitingRows, doneRows, meetings, [daily], habitAll, own, countsNow] = await Promise.all([
    // Due today, plus anything you're working toward: started on or before today and due later.
    selectTasks().where(and(eq(tasks.status, 'open'), or(eq(tasks.dueDate, d), and(lte(tasks.startDate, d), gt(tasks.dueDate, d))))),
    selectTasks().where(eq(tasks.status, 'waiting')),
    // Done today: finished items, plus repeating ones that rolled forward today.
    selectTasks().where(and(completedOn(d), or(eq(tasks.status, 'done'), isNotNull(tasks.recurrence)))),
    db.select().from(notes).where(and(eq(notes.kind, 'meeting'), eq(notes.date, d))).orderBy(asc(notes.startTime)),
    db.select().from(notes).where(and(eq(notes.kind, 'daily'), eq(notes.date, d))),
    habitViews(d),
    ownOccurrences(d, d),
    counts(d),
  ]);
  const attendees = meetings.length
    ? await db
        .select({ noteId: meetingPeople.noteId, id: people.id, name: people.name })
        .from(meetingPeople)
        .innerJoin(people, eq(meetingPeople.personId, people.id))
        .where(inArray(meetingPeople.noteId, meetings.map((m) => m.id)))
    : [];

  return c.json({
    date: d,
    // Tasks with a time come first, in time order; the rest keep their dragged order.
    // Due today first (timed ones in time order, the rest in their dragged order), then what you're working
    // toward, soonest deadline first.
    items: dueRows
      .sort((a, b) => {
        const aw = a.dueDate !== d;
        const bw = b.dueDate !== d;
        if (aw !== bw) return aw ? 1 : -1;
        if (aw) return (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || byManual(a, b);
        return a.dueTime && b.dueTime ? a.dueTime.localeCompare(b.dueTime) : a.dueTime ? -1 : b.dueTime ? 1 : byManual(a, b);
      })
      .map(taskItem),
    waiting: waitingRows.sort(byManual).map(taskItem),
    done: doneRows.map(taskItem),
    meetings: meetings.map((m) => ({
      id: m.id,
      title: m.title,
      date: m.date,
      startTime: m.startTime,
      endTime: m.endTime,
      taskId: m.taskId,
      people: attendees.filter((a) => a.noteId === m.id).map(({ id, name }) => ({ id, name })),
    })),
    // Your own events today. Connected calendars load separately (GET /api/events) so Today never waits on them.
    events: own.filter((o) => touchesDay(o, d)).sort(byStart),
    daily: daily ? { id: daily.id, body: daily.body } : { id: null, body: await dailyTemplate() },
    // Only the habits that apply today, each with its streak.
    habits: habitAll.filter((h) => h.scheduledToday),
    counts: countsNow,
  });
});

/* ---------- Review, Inbox, Upcoming ---------- */

items.get('/review', async (c) => {
  const d = clientDate(c.req.query('date'));
  const rows = await selectTasks()
    .where(and(eq(tasks.status, 'open'), lt(tasks.dueDate, d)))
    .orderBy(asc(tasks.dueDate));
  return c.json(rows.map(taskItem));
});

/** Move every overdue open task to one day (today, or next Monday). Returns their old dates for Undo. */
items.post('/review/move', async (c) => {
  const d = clientDate(c.req.query('date'));
  const { to } = z.object({ to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(await c.req.json());
  const rows = await db
    .select({ id: tasks.id, dueDate: tasks.dueDate })
    .from(tasks)
    .where(and(eq(tasks.status, 'open'), lt(tasks.dueDate, d)));
  if (rows.length) await db.update(tasks).set({ dueDate: to, updatedAt: new Date() }).where(inArray(tasks.id, rows.map((r) => r.id)));
  return c.json({ moved: rows });
});

/** Undo for a bulk move: put each task back on its own date. */
items.post('/review/restore', async (c) => {
  const { moved } = z.object({ moved: z.array(z.object({ id: z.string().uuid(), dueDate: z.string().nullable() })).max(2000) }).parse(await c.req.json());
  for (const m of moved) await db.update(tasks).set({ dueDate: m.dueDate, updatedAt: new Date() }).where(eq(tasks.id, m.id));
  return c.json({ ok: true });
});

/* ---------- Catch up ---------- */

items.get('/catchup', async (c) => {
  const d = clientDate(c.req.query('date'));
  const rows = await selectTasks().where(carriedOver(d)).orderBy(asc(tasks.dueDate), asc(tasks.createdAt));
  return c.json(rows.map(taskItem));
});

/**
 * Sort one carried-over action: back to today, later (a date, or someday with no date), or never
 * (dropped). Returns what it was so the client can undo with PATCH.
 */
items.post('/catchup/:id{[0-9a-fA-F-]{36}}', async (c) => {
  const d = clientDate(c.req.query('date'));
  const body = z
    .discriminatedUnion('to', [
      z.object({ to: z.literal('today') }),
      z.object({ to: z.literal('never') }),
      z.object({ to: z.literal('later'), date: z.union([dateStr, z.literal('someday')]) }),
    ])
    .parse(await c.req.json());
  const [was] = await db
    .select({ id: tasks.id, status: tasks.status, dueDate: tasks.dueDate })
    .from(tasks)
    .where(eq(tasks.id, c.req.param('id')));
  if (!was) throw new HTTPException(404, { message: 'We couldn’t find that. It may have been deleted.' });
  const set =
    body.to === 'today'
      ? { dueDate: d, status: 'open' as const }
      : body.to === 'never'
        ? { status: 'dropped' as const }
        : body.date === 'someday'
          ? { status: 'open' as const, dueDate: null, dueTime: null }
          : { status: 'open' as const, dueDate: body.date };
  if (body.to === 'later' && body.date !== 'someday' && body.date < d) throw new HTTPException(400, { message: 'Pick today or a day after' });
  await db.update(tasks).set({ ...set, updatedAt: new Date() }).where(eq(tasks.id, was.id));
  return c.json({ was });
});

/** Everything carried over, back to today at once. Returns old dates for Undo via /catchup/restore. */
items.post('/catchup/all', async (c) => {
  const d = clientDate(c.req.query('date'));
  const rows = await db.select({ id: tasks.id, dueDate: tasks.dueDate }).from(tasks).where(carriedOver(d));
  if (rows.length) await db.update(tasks).set({ dueDate: d, updatedAt: new Date() }).where(inArray(tasks.id, rows.map((r) => r.id)));
  return c.json({ moved: rows });
});

/** Undo for one card or a bulk move: put each action back exactly as it was. */
items.post('/catchup/restore', async (c) => {
  const { moved } = z
    .object({ moved: z.array(z.object({ id: z.string().uuid(), dueDate: z.string().nullable(), status: status.optional() })).max(2000) })
    .parse(await c.req.json());
  for (const m of moved)
    await db
      .update(tasks)
      .set({ dueDate: m.dueDate, ...(m.status ? { status: m.status } : {}), updatedAt: new Date() })
      .where(eq(tasks.id, m.id));
  return c.json({ ok: true });
});

items.get('/inbox', async (c) => {
  const rows = await selectTasks()
    .where(and(eq(tasks.status, 'open'), isNull(tasks.area), topLevel))
    .orderBy(desc(tasks.createdAt));
  return c.json(rows.map(taskItem));
});

items.get('/upcoming', async (c) => {
  const d = clientDate(c.req.query('date'));
  const rows = await selectTasks()
    .where(and(eq(tasks.status, 'open'), sql`${tasks.dueDate} > ${d}::date`))
    .orderBy(asc(tasks.dueDate));
  return c.json(rows.map(taskItem));
});

/* ---------- Areas ---------- */

/** Open, waiting, and someday actions plus recent done ones, for one area, unfiled ("none"), or all. */
async function actionsIn(area: string | null | 'all') {
  const where = area === 'all' ? undefined : area === null ? isNull(tasks.area) : eq(tasks.area, area);
  const open = await selectTasks()
    .where(and(where, topLevel, inArray(tasks.status, ['open', 'waiting', 'someday'])))
    .orderBy(asc(tasks.dueDate), asc(tasks.createdAt));
  const done = await doneIn(area, null, 10);
  const [total] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(where, topLevel, eq(tasks.status, 'done')));
  const order = (s: string) => (s === 'open' ? 0 : s === 'waiting' ? 1 : 2);
  return {
    area,
    tasks: open.sort((x, y) => order(x.status) - order(y.status) || byManual(x, y)).map(taskItem),
    done,
    doneTotal: total.n,
  };
}

/** Done tasks in an area, newest first, a page at a time: `before` is the last one already shown. */
async function doneIn(area: string | null | 'all', before: { at: Date; id: string } | null, limit: number) {
  const where = area === 'all' ? undefined : area === null ? isNull(tasks.area) : eq(tasks.area, area);
  const after = before
    ? or(lt(tasks.completedAt, before.at), and(eq(tasks.completedAt, before.at), lt(tasks.id, before.id)))
    : undefined;
  const rows = await selectTasks()
    .where(and(where, topLevel, eq(tasks.status, 'done'), after))
    .orderBy(desc(tasks.completedAt), desc(tasks.id))
    .limit(limit);
  return rows.map(taskItem);
}

items.get('/areas/:area', async (c) => c.json(await actionsIn((await requireArea(c.req.param('area'))).id)));

items.get('/actions', async (c) => {
  const q = c.req.query('area') || 'all';
  return c.json(await actionsIn(q === 'all' ? 'all' : q === 'none' ? null : (await requireArea(q)).id));
});

/** More of an area's done tasks: `?before=<id of the last one shown>&limit=20`. */
items.get('/actions/:area/done', async (c) => {
  const q = c.req.param('area');
  const area = q === 'all' ? 'all' : q === 'none' ? null : (await requireArea(q)).id;
  const limit = Math.min(50, Math.max(1, Number(c.req.query('limit')) || 20));
  const id = c.req.query('before');
  let before: { at: Date; id: string } | null = null;
  if (id) {
    const [row] = await db.select({ at: tasks.completedAt }).from(tasks).where(eq(tasks.id, id));
    if (row?.at) before = { at: row.at, id };
  }
  return c.json(await doneIn(area, before, limit));
});

/* ---------- Tasks ---------- */

const TaskInput = z.object({
  title: z.string().trim().min(1).max(200, 'Keep task names to 200 characters'),
  parentId: z.string().uuid().nullable().optional(),
  area: area.nullable().optional(),
  status: status.optional(),
  dueDate: dateStr.nullable().optional(),
  startDate: dateStr.nullable().optional(),
  dueTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
    .nullable()
    .optional(),
  flagged: z.boolean().optional(),
  recurrence: rule.nullable().optional(),
  body: z.string().max(500_000).optional(),
  sort: z.number().int().optional(),
  stage: z.string().max(40).nullable().optional(),
  /** Catch up: when you say it's already done, it counts on the day it was planned for, not the day you said so. */
  doneOn: dateStr.optional(),
});

/** Your status labels, when they're on; null when they're off. */
async function statusList() {
  const o = taskOptions(await getSetting('tasks', null));
  return o.statuses ? o.statusList : null;
}

class Bad extends HTTPException {
  constructor(message: string) {
    super(400, { message });
  }
}

async function checkParent(parentId: string, selfId?: string) {
  if (parentId === selfId) throw new Bad('A task can’t be its own sub-task');
  const [p] = await db.select().from(tasks).where(eq(tasks.id, parentId));
  if (!p) throw new Bad('That parent task doesn’t exist');
  if (p.parentId) throw new Bad('Sub-tasks can’t have sub-tasks of their own');
  if (selfId) {
    const [kid] = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.parentId, selfId)).limit(1);
    if (kid) throw new Bad('This task has sub-tasks, so it stays top-level');
  }
}

/** A start date only makes sense before a due date: without one, or on or after it, there's no start. */
// A start can be any day up to and including the due date, past days too (for work already underway).
const keepStart = (start: string | null | undefined, due: string | null | undefined) => (start && due && start <= due ? start : null);

export async function createTask(input: z.infer<typeof TaskInput>, today?: string, id?: string) {
  delete (input as { doneOn?: string }).doneOn;
  const values: typeof tasks.$inferInsert = { ...input, ...(id ? { id } : {}), completedAt: input.status === 'done' ? new Date() : null };
  // A time needs a day (today, if none was given), and no day means no time.
  if (values.dueTime && !values.dueDate) values.dueDate = today ?? null;
  if (!values.dueDate) values.dueTime = null;
  values.startDate = keepStart(values.startDate, values.dueDate);
  // With statuses on, a new task starts at the first open one (or the done one, if it's born finished).
  if (values.stage === undefined) {
    const list = await statusList();
    if (list) values.stage = (input.status === 'done' ? defaultDone(list) : defaultOpen(list))?.id ?? null;
  }
  if (input.area && !input.parentId) await requireArea(input.area);
  if (input.parentId) {
    await checkParent(input.parentId);
    values.area = null;
  }
  const [row] = await db.insert(tasks).values(values).returning();
  return row;
}

items.post('/tasks', async (c) => {
  const raw = await c.req.json();
  const id = clientId(raw);
  const prev = await already(tasks, id);
  if (prev) return c.json(prev);
  const input = TaskInput.parse(raw);
  return c.json(await createTask(input, clientDate(c.req.query('date')), id), 201);
});

/** Top-level open tasks, for "Part of" and "Linked task" pickers. */
items.get('/tasks', async (c) => {
  const rows = await db
    .select({ id: tasks.id, title: tasks.title, area: tasks.area })
    .from(tasks)
    .where(and(topLevel, inArray(tasks.status, ['open', 'waiting', 'someday'])))
    .orderBy(asc(tasks.title));
  return c.json(rows);
});

/**
 * Tasks a task can be part of: open or waiting top-level tasks in one area (`none` for no area),
 * minus the task itself. `include` keeps the current parent in the list even if it's done.
 */
items.get('/tasks/parents', async (c) => {
  const q = c.req.query('area') || 'none';
  const exclude = c.req.query('exclude');
  const include = c.req.query('include');
  // "all" (what the picker asks for now) offers every area; a single area still works for older clients.
  const inArea = q === 'all' ? undefined : q === 'none' ? isNull(tasks.area) : eq(tasks.area, q);
  const open = and(topLevel, inArea, inArray(tasks.status, ['open', 'waiting']), exclude ? ne(tasks.id, exclude) : undefined);
  const rows = await db
    .select({ id: tasks.id, title: tasks.title, area: tasks.area })
    .from(tasks)
    .where(include ? or(open, eq(tasks.id, include)) : open)
    .orderBy(asc(tasks.title));
  return c.json(rows);
});

items.get('/tasks/:id', async (c) => {
  const id = c.req.param('id');
  const [row] = await selectTasks().where(eq(tasks.id, id));
  if (!row) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
  const subtasks = (await selectTasks().where(and(eq(tasks.parentId, id), ne(tasks.status, 'dropped')))).sort(
    (a, b) => Number(a.status === 'done') - Number(b.status === 'done') || byManual(a, b),
  );
  const related = await db.execute(sql`
    select n.id, n.kind, n.title, n.date, n.start_time as "startTime"
    from notes n
    where n.task_id = ${id} or n.id in (select from_id from links where to_id = ${id})
    order by coalesce(n.date, n.updated_at::date) desc, n.updated_at desc`);
  return c.json({
    task: taskItem(row),
    subtasks: subtasks.map(taskItem),
    notes: (related as unknown as { rows: unknown[] }).rows,
  });
});

items.patch('/tasks/:id', async (c) => {
  const id = c.req.param('id');
  const today = clientDate(c.req.query('date'));
  const input = TaskInput.partial().parse(await c.req.json());
  const [cur] = await db.select().from(tasks).where(eq(tasks.id, id));
  if (!cur) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
  const { doneOn, ...fields } = input;
  const set: Partial<typeof tasks.$inferInsert> = { ...fields, updatedAt: new Date() };
  // Noon on the planned day, so it lands on that day in every recap and count. Never a future day.
  const doneAt = () => (doneOn && doneOn < today ? instant(doneOn, '12:00') : new Date());

  // Statuses and done move together: a done status checks the task off, checking it off sets the done
  // status, and reopening (or an open status on a finished task) puts it back to an open one.
  const list = input.stage !== undefined || input.status ? await statusList() : null;
  if (list) {
    const label = input.stage ? list.find((x) => x.id === input.stage) : undefined;
    if (input.stage !== undefined && !input.status) {
      if (label?.done && cur.status !== 'done') input.status = 'done';
      else if (label && !label.done && cur.status === 'done') input.status = 'open';
    } else if (input.status === 'done' && input.stage === undefined) set.stage = defaultDone(list)?.id ?? null;
    else if (input.status === 'open' && input.stage === undefined && cur.status === 'done') set.stage = defaultOpen(list)?.id ?? null;
    if (input.status) set.status = input.status;
  }

  if (input.area) await requireArea(input.area);
  // A time needs a day, and clearing the day clears the time.
  if (input.dueDate === null) set.dueTime = null;
  else if (input.dueTime && !(input.dueDate ?? cur.dueDate)) set.dueDate = today;
  // The start date stays before the due date; moving the due date earlier than the start clears the start.
  if (input.startDate !== undefined || input.dueDate !== undefined) {
    const start = keepStart(input.startDate !== undefined ? input.startDate : cur.startDate, set.dueDate !== undefined ? set.dueDate : cur.dueDate);
    if (start !== cur.startDate || input.startDate !== undefined) set.startDate = start;
  }

  if (input.parentId) {
    await checkParent(input.parentId, id);
    set.area = null;
  } else if (input.parentId === null && cur.parentId) {
    // Promoted to top level: keep the parent's area.
    const [p] = await db.select().from(tasks).where(eq(tasks.id, cur.parentId));
    set.area = input.area ?? p?.area ?? null;
  }

  if (input.status && input.status !== cur.status) {
    if (input.status === 'done' && cur.recurrence) {
      // Repeating tasks roll forward instead of closing.
      set.status = 'open';
      set.dueDate = nextOccurrence(cur.recurrence, cur.dueDate, today);
      // A head start moves with it: the same number of days before the next due date.
      if (cur.startDate && cur.dueDate) {
        const lead = Math.round((Date.parse(cur.dueDate) - Date.parse(cur.startDate)) / 86_400_000);
        set.startDate = addDays(set.dueDate, -lead);
      }
      set.completedAt = new Date();
      // Back to the start for the next one.
      if (list) set.stage = defaultOpen(list)?.id ?? null;
    } else if (input.status === 'done' || input.status === 'dropped') {
      set.completedAt = doneAt();
      if (input.status === 'done')
        await db
          .update(tasks)
          .set({ status: 'done', completedAt: new Date(), updatedAt: new Date(), ...(list ? { stage: defaultDone(list)?.id ?? null } : {}) })
          .where(and(eq(tasks.parentId, id), inArray(tasks.status, ['open', 'waiting', 'someday'])));
    } else set.completedAt = null;
  }

  const [row] = await db.update(tasks).set(set).where(eq(tasks.id, id)).returning();
  if (input.title !== undefined) await relabelMentions(db, 'task', id, row.title);
  return c.json({ ...row, rolledTo: cur.recurrence && input.status === 'done' ? row.dueDate : undefined });
});

/** Save a dragged order: the given tasks get sort 10, 20, 30… in that order; nothing else changes. */
items.post('/tasks/reorder', async (c) => {
  const { ids } = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }).parse(await c.req.json());
  if (new Set(ids).size !== ids.length) throw new Bad('Each task once');
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.update(tasks).set({ sort: (i + 1) * 10 }).where(eq(tasks.id, id));
  });
  return c.json({ ok: true });
});

items.delete('/tasks/:id', async (c) => {
  await db.delete(tasks).where(eq(tasks.id, c.req.param('id')));
  return c.json({ ok: true });
});

