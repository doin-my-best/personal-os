import { and, asc, desc, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.js';
import { AREAS, STATUSES, habitLogs, habits, meetingPeople, notes, people, projects, tasks, type Status } from '../db/schema.js';
import { APP_TZ, addDays, clientDate, isDate } from '../lib/dates.js';
import { nextProjectNumber } from '../lib/numbering.js';
import { isValidRule, nextOccurrence } from '../lib/recurrence.js';

export const items = new Hono();

const dateStr = z.string().refine(isDate, 'Use YYYY-MM-DD');
const area = z.enum(AREAS);
const status = z.enum(STATUSES);
const rule = z.string().refine(isValidRule, 'Unknown repeat rule');

/* ---------- shapes ---------- */

const taskCols = {
  id: tasks.id,
  title: tasks.title,
  status: tasks.status,
  dueDate: tasks.dueDate,
  flagged: tasks.flagged,
  ownArea: tasks.area,
  projectId: tasks.projectId,
  projectNumber: projects.number,
  projectTitle: projects.title,
  projectArea: projects.area,
  recurrence: tasks.recurrence,
  body: tasks.body,
  sort: tasks.sort,
  completedAt: tasks.completedAt,
  createdAt: tasks.createdAt,
};

type TaskRow = {
  [K in keyof typeof taskCols]: unknown;
} & { ownArea: string | null; projectArea: string | null; flagged: boolean; sort: number; createdAt: Date };

function taskItem(r: TaskRow) {
  const { ownArea, projectArea, ...rest } = r;
  return { type: 'task' as const, ...rest, area: ownArea ?? projectArea ?? null };
}

const openTaskCount = sql<number>`(select count(*)::int from tasks t where t.project_id = ${projects.id} and t.status in ('open','waiting'))`;

function projectItem(p: typeof projects.$inferSelect & { openTasks?: number }) {
  return { type: 'project' as const, ...p };
}

function selectTasks() {
  return db.select(taskCols).from(tasks).leftJoin(projects, eq(tasks.projectId, projects.id));
}

function selectProjects() {
  return db.select({ p: projects, openTasks: openTaskCount }).from(projects);
}

const bySort = <T extends { flagged: boolean; sort: number; createdAt: Date }>(a: T, b: T) =>
  Number(b.flagged) - Number(a.flagged) || a.sort - b.sort || +new Date(a.createdAt) - +new Date(b.createdAt);

const completedOn = (col: typeof tasks.completedAt | typeof projects.completedAt, d: string) =>
  sql`(${col} at time zone ${APP_TZ})::date = ${d}::date`;

async function counts(d: string) {
  const [inbox] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(eq(tasks.status, 'open'), isNull(tasks.area), isNull(tasks.projectId)));
  const [rt] = await db.select({ n: sql<number>`count(*)::int` }).from(tasks).where(and(eq(tasks.status, 'open'), lt(tasks.dueDate, d)));
  const [rp] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(projects)
    .where(and(eq(projects.status, 'open'), lt(projects.dueDate, d)));
  return { inbox: inbox.n, review: rt.n + rp.n };
}

/* ---------- Today ---------- */

items.get('/counts', async (c) => c.json(await counts(clientDate(c.req.query('date')))));

items.get('/today', async (c) => {
  const d = clientDate(c.req.query('date'));
  const dueTasks = (await selectTasks().where(and(eq(tasks.status, 'open'), eq(tasks.dueDate, d)))).map(taskItem);
  const dueProjects = (await selectProjects().where(and(eq(projects.status, 'open'), eq(projects.dueDate, d)))).map((r) =>
    projectItem({ ...r.p, openTasks: r.openTasks }),
  );
  const waitingTasks = (await selectTasks().where(eq(tasks.status, 'waiting'))).map(taskItem);
  const waitingProjects = (await selectProjects().where(eq(projects.status, 'waiting'))).map((r) =>
    projectItem({ ...r.p, openTasks: r.openTasks }),
  );
  const doneTasks = (await selectTasks().where(and(eq(tasks.status, 'done'), completedOn(tasks.completedAt, d)))).map(taskItem);
  const doneProjects = (await db.select().from(projects).where(and(eq(projects.status, 'done'), completedOn(projects.completedAt, d)))).map(
    (p) => projectItem(p),
  );

  const meetings = await db
    .select()
    .from(notes)
    .where(and(eq(notes.kind, 'meeting'), eq(notes.date, d)))
    .orderBy(asc(notes.startTime));
  const attendees = meetings.length
    ? await db
        .select({ noteId: meetingPeople.noteId, id: people.id, name: people.name })
        .from(meetingPeople)
        .innerJoin(people, eq(meetingPeople.personId, people.id))
        .where(inArray(meetingPeople.noteId, meetings.map((m) => m.id)))
    : [];

  const [daily] = await db.select().from(notes).where(and(eq(notes.kind, 'daily'), eq(notes.date, d)));

  const habitRows = await db.select().from(habits).where(eq(habits.archived, false)).orderBy(asc(habits.sort), asc(habits.name));
  const from = addDays(d, -6);
  const logs = await db
    .select()
    .from(habitLogs)
    .where(and(sql`${habitLogs.date} between ${from}::date and ${d}::date`));
  const week = Array.from({ length: 7 }, (_, i) => addDays(from, i));

  return c.json({
    date: d,
    items: [...dueProjects, ...dueTasks].sort(bySort),
    waiting: [...waitingProjects, ...waitingTasks].sort(bySort),
    done: [...doneProjects, ...doneTasks],
    meetings: meetings.map((m) => ({
      id: m.id,
      title: m.title,
      date: m.date,
      startTime: m.startTime,
      endTime: m.endTime,
      projectId: m.projectId,
      people: attendees.filter((a) => a.noteId === m.id).map(({ id, name }) => ({ id, name })),
    })),
    daily: daily ? { id: daily.id, body: daily.body } : { id: null, body: '' },
    habits: habitRows.map((h) => ({
      ...h,
      today: logs.find((l) => l.habitId === h.id && l.date === d)?.value ?? 0,
      week: week.map((day) => ({ date: day, value: logs.find((l) => l.habitId === h.id && l.date === day)?.value ?? 0 })),
    })),
    counts: await counts(d),
  });
});

/* ---------- Review, Inbox, Upcoming ---------- */

items.get('/review', async (c) => {
  const d = clientDate(c.req.query('date'));
  const t = (await selectTasks().where(and(eq(tasks.status, 'open'), lt(tasks.dueDate, d)))).map(taskItem);
  const p = (await selectProjects().where(and(eq(projects.status, 'open'), lt(projects.dueDate, d)))).map((r) =>
    projectItem({ ...r.p, openTasks: r.openTasks }),
  );
  return c.json([...p, ...t].sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))));
});

items.get('/inbox', async (c) => {
  const rows = await selectTasks()
    .where(and(eq(tasks.status, 'open'), isNull(tasks.area), isNull(tasks.projectId)))
    .orderBy(desc(tasks.createdAt));
  return c.json(rows.map(taskItem));
});

items.get('/upcoming', async (c) => {
  const d = clientDate(c.req.query('date'));
  const t = (await selectTasks().where(and(eq(tasks.status, 'open'), sql`${tasks.dueDate} > ${d}::date`))).map(taskItem);
  const p = (await selectProjects().where(and(eq(projects.status, 'open'), sql`${projects.dueDate} > ${d}::date`))).map((r) =>
    projectItem({ ...r.p, openTasks: r.openTasks }),
  );
  return c.json([...p, ...t].sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))));
});

/* ---------- Areas ---------- */

items.get('/areas', async (c) => {
  const out = [];
  for (const a of AREAS) {
    const [t] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(tasks)
      .leftJoin(projects, eq(tasks.projectId, projects.id))
      .where(and(eq(tasks.status, 'open'), sql`coalesce(${tasks.area}, ${projects.area}) = ${a}`));
    const [p] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(projects)
      .where(and(eq(projects.area, a), inArray(projects.status, ['open', 'waiting'])));
    out.push({ area: a, openTasks: t.n, projects: p.n });
  }
  return c.json(out);
});

items.get('/areas/:area', async (c) => {
  const a = area.parse(c.req.param('area'));
  const projectRows = (await selectProjects()
    .where(and(eq(projects.area, a), inArray(projects.status, ['open', 'waiting', 'someday'])))
    .orderBy(asc(projects.number), asc(projects.createdAt))).map((r) => projectItem({ ...r.p, openTasks: r.openTasks }));
  const taskRows = (await selectTasks()
    .where(and(eq(tasks.area, a), isNull(tasks.projectId), inArray(tasks.status, ['open', 'waiting', 'someday'])))
    .orderBy(asc(tasks.dueDate), asc(tasks.createdAt))).map(taskItem);
  const doneT = (await selectTasks()
    .where(and(eq(tasks.area, a), isNull(tasks.projectId), eq(tasks.status, 'done')))
    .orderBy(desc(tasks.completedAt))
    .limit(15)).map(taskItem);
  const doneP = (await db.select().from(projects).where(and(eq(projects.area, a), eq(projects.status, 'done'))).orderBy(desc(projects.completedAt)).limit(15)).map((p) => projectItem(p));
  return c.json({ area: a, projects: projectRows, tasks: taskRows, done: [...doneP, ...doneT] });
});

/* ---------- Tasks ---------- */

const TaskInput = z.object({
  title: z.string().trim().min(1).max(500),
  projectId: z.string().uuid().nullable().optional(),
  area: area.nullable().optional(),
  status: status.optional(),
  dueDate: dateStr.nullable().optional(),
  flagged: z.boolean().optional(),
  recurrence: rule.nullable().optional(),
  body: z.string().max(200_000).optional(),
  sort: z.number().int().optional(),
});

items.post('/tasks', async (c) => {
  const input = TaskInput.parse(await c.req.json());
  const [row] = await db
    .insert(tasks)
    .values({ ...input, completedAt: input.status === 'done' ? new Date() : null })
    .returning();
  return c.json(row, 201);
});

async function applyStatus(kind: 'task' | 'project', id: string, next: Status | undefined, today: string) {
  if (!next) return {};
  if (next === 'done' || next === 'dropped') {
    if (kind === 'task' && next === 'done') {
      const [t] = await db.select().from(tasks).where(eq(tasks.id, id));
      if (t?.recurrence && t.status !== 'done') {
        await db.insert(tasks).values({
          title: t.title,
          projectId: t.projectId,
          area: t.area,
          flagged: t.flagged,
          recurrence: t.recurrence,
          body: t.body,
          dueDate: nextOccurrence(t.recurrence, t.dueDate, today),
        });
        return { completedAt: new Date(), recurrence: null };
      }
    }
    return { completedAt: new Date() };
  }
  return { completedAt: null };
}

items.get('/tasks/:id', async (c) => {
  const [row] = await selectTasks().where(eq(tasks.id, c.req.param('id')));
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json(taskItem(row));
});

items.patch('/tasks/:id', async (c) => {
  const id = c.req.param('id');
  const input = TaskInput.partial().parse(await c.req.json());
  const extra = await applyStatus('task', id, input.status, clientDate(c.req.query('date')));
  const [row] = await db
    .update(tasks)
    .set({ ...input, ...extra, updatedAt: new Date() })
    .where(eq(tasks.id, id))
    .returning();
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json(row);
});

items.delete('/tasks/:id', async (c) => {
  await db.delete(tasks).where(eq(tasks.id, c.req.param('id')));
  return c.json({ ok: true });
});

/* ---------- Projects ---------- */

const ProjectInput = z.object({
  title: z.string().trim().min(1).max(300),
  area: area.optional(),
  status: status.optional(),
  dueDate: dateStr.nullable().optional(),
  flagged: z.boolean().optional(),
  body: z.string().max(500_000).optional(),
  sort: z.number().int().optional(),
});

items.get('/projects', async (c) => {
  const which = c.req.query('status') ?? 'active';
  const statuses: Status[] = which === 'all' ? [...STATUSES] : which === 'done' ? ['done', 'dropped'] : ['open', 'waiting', 'someday'];
  const rows = await selectProjects()
    .where(inArray(projects.status, statuses))
    .orderBy(asc(projects.area), asc(projects.number), asc(projects.createdAt));
  return c.json(rows.map((r) => projectItem({ ...r.p, openTasks: r.openTasks })));
});

items.post('/projects', async (c) => {
  const input = ProjectInput.parse(await c.req.json());
  const a = input.area ?? 'work';
  const number = a === 'work' ? await nextProjectNumber(db, clientDate(c.req.query('date'))) : null;
  const [row] = await db.insert(projects).values({ ...input, area: a, number }).returning();
  return c.json(row, 201);
});

items.get('/projects/:id', async (c) => {
  const id = c.req.param('id');
  const [r] = await selectProjects().where(eq(projects.id, id));
  if (!r) return c.json({ error: 'Not found' }, 404);
  const projectTasks = (await selectTasks().where(and(eq(tasks.projectId, id), ne(tasks.status, 'dropped')))).map(taskItem);
  const related = await db.execute(sql`
    select n.id, n.kind, n.title, n.date, n.start_time as "startTime", n.updated_at as "updatedAt"
    from notes n
    where n.project_id = ${id} or n.id in (select from_id from links where to_id = ${id})
    order by coalesce(n.date, n.updated_at::date) desc, n.updated_at desc`);
  return c.json({
    project: projectItem({ ...r.p, openTasks: r.openTasks }),
    tasks: projectTasks.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || bySort(a as never, b as never)),
    notes: (related as unknown as { rows: unknown[] }).rows,
  });
});

items.patch('/projects/:id', async (c) => {
  const id = c.req.param('id');
  const input = ProjectInput.partial().parse(await c.req.json());
  const extra: Record<string, unknown> = await applyStatus('project', id, input.status, clientDate(c.req.query('date')));
  if (input.area === 'work') {
    const [p] = await db.select().from(projects).where(eq(projects.id, id));
    if (p && !p.number) extra.number = await nextProjectNumber(db, clientDate(c.req.query('date')));
  }
  const [row] = await db
    .update(projects)
    .set({ ...input, ...extra, updatedAt: new Date() })
    .where(eq(projects.id, id))
    .returning();
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json(row);
});

items.delete('/projects/:id', async (c) => {
  const id = c.req.param('id');
  await db.delete(tasks).where(eq(tasks.projectId, id));
  await db.delete(projects).where(eq(projects.id, id));
  return c.json({ ok: true });
});
