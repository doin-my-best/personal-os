import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.js';
import { listItems, lists, meetingPeople, notes, people, tasks } from '../db/schema.js';
import { isDate } from '../lib/dates.js';
import { requireArea } from '../lib/areas.js';
import { relabelMentions, saveLinks } from '../lib/links.js';
import { dailyTemplate, insertUnderHeading } from '../lib/daily.js';

export const notesApi = new Hono();

const dateStr = z.string().refine(isDate, 'Use YYYY-MM-DD');
const time = z.string().regex(/^\d{2}:\d{2}$/);

function snippet(body: string) {
  return body
    .replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, '$1')
    .replace(/[#*_>`-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

async function setPeople(noteId: string, personIds: string[] | undefined) {
  if (!personIds) return;
  await db.delete(meetingPeople).where(eq(meetingPeople.noteId, noteId));
  if (personIds.length) await db.insert(meetingPeople).values(personIds.map((personId) => ({ noteId, personId }))).onConflictDoNothing();
}

/* ---------- Notes and meetings ---------- */

const NoteInput = z.object({
  kind: z.enum(['note', 'meeting']).optional(),
  title: z.string().max(300).optional(),
  body: z.string().max(500_000).optional(),
  date: dateStr.nullable().optional(),
  startTime: time.nullable().optional(),
  endTime: time.nullable().optional(),
  taskId: z.string().uuid().nullable().optional(),
  area: z.string().trim().min(1).max(60).nullable().optional(),
  personIds: z.array(z.string().uuid()).optional(),
});

/**
 * List notes. kind: note | meeting | daily. Filters: q (title, body, or a linked task's A-number), area (or "none"),
 * month (YYYY-MM) or day (YYYY-MM-DD) for meetings and dailies. sort: recent | title. Paged with limit and offset.
 */
notesApi.get('/notes', async (c) => {
  const kind = c.req.query('kind');
  const q = c.req.query('q')?.trim();
  const area = c.req.query('area');
  const month = c.req.query('month');
  const day = c.req.query('day');
  const sort = c.req.query('sort') === 'title' ? 'title' : 'recent';
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 40));
  const offset = Math.max(0, Number(c.req.query('offset')) || 0);
  const conds = [];
  if (kind) conds.push(eq(notes.kind, kind));
  if (q)
    conds.push(
      or(
        ilike(notes.title, `%${q}%`),
        ilike(notes.body, `%${q}%`),
        sql`${notes.taskId} in (select id from tasks where number ilike ${`%${q}%`} or title ilike ${`%${q}%`})`,
      ),
    );
  if (area === 'none') conds.push(sql`${notes.area} is null`);
  else if (area) conds.push(eq(notes.area, area));
  if (day && isDate(day)) conds.push(eq(notes.date, day));
  else if (month && /^\d{4}-\d{2}$/.test(month)) conds.push(sql`to_char(${notes.date}, 'YYYY-MM') = ${month}`);
  const dated = kind === 'meeting' || kind === 'daily';
  const order =
    sort === 'title'
      ? [asc(sql`lower(${notes.title})`)]
      : dated
        ? [desc(notes.date), desc(notes.startTime)]
        : [desc(notes.updatedAt)];
  const rows = await db
    .select()
    .from(notes)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(...order)
    .limit(limit + 1)
    .offset(offset);
  return c.json({
    items: rows.slice(0, limit).map((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      date: n.date,
      startTime: n.startTime,
      area: n.area,
      updatedAt: n.updatedAt,
      snippet: snippet(n.body),
    })),
    hasMore: rows.length > limit,
  });
});

/** Which days in a month have meetings and a daily note: { "2026-12-04": { meetings: 3, daily: true } }. */
notesApi.get('/notes/calendar', async (c) => {
  const month = c.req.query('month') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return c.json({});
  const rows = await db
    .select({ date: notes.date, kind: notes.kind, n: sql<number>`count(*)::int` })
    .from(notes)
    .where(and(inArray(notes.kind, ['meeting', 'daily']), sql`to_char(${notes.date}, 'YYYY-MM') = ${month}`))
    .groupBy(notes.date, notes.kind);
  const out: Record<string, { meetings: number; daily: boolean }> = {};
  for (const r of rows) {
    if (!r.date) continue;
    out[r.date] ??= { meetings: 0, daily: false };
    if (r.kind === 'meeting') out[r.date].meetings = r.n;
    else out[r.date].daily = true;
  }
  return c.json(out);
});

notesApi.post('/notes', async (c) => {
  const { personIds, ...input } = NoteInput.parse(await c.req.json());
  if (input.area) await requireArea(input.area);
  const [row] = await db.insert(notes).values({ kind: input.kind ?? 'note', ...input }).returning();
  await setPeople(row.id, personIds);
  if (row.body) await saveLinks(db, row.id, row.body);
  return c.json(row, 201);
});

notesApi.get('/notes/:id', async (c) => {
  const id = c.req.param('id');
  const [n] = await db.select().from(notes).where(eq(notes.id, id));
  if (!n) return c.json({ error: 'Not found' }, 404);
  const attendees = await db
    .select({ id: people.id, name: people.name })
    .from(meetingPeople)
    .innerJoin(people, eq(meetingPeople.personId, people.id))
    .where(eq(meetingPeople.noteId, id));
  const [task] = n.taskId
    ? await db.select({ id: tasks.id, number: tasks.number, title: tasks.title }).from(tasks).where(eq(tasks.id, n.taskId))
    : [];
  const backlinks = await db.execute(
    sql`select id, kind, title, date from notes where id in (select from_id from links where to_id = ${id}) order by updated_at desc`,
  );
  return c.json({ note: n, people: attendees, task: task ?? null, backlinks: (backlinks as unknown as { rows: unknown[] }).rows });
});

notesApi.patch('/notes/:id', async (c) => {
  const id = c.req.param('id');
  const { personIds, ...input } = NoteInput.partial().parse(await c.req.json());
  if (input.area) await requireArea(input.area);
  const [row] = await db
    .update(notes)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(notes.id, id))
    .returning();
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (input.title !== undefined) await relabelMentions(db, 'note', id, row.title || row.date || 'Note');
  await setPeople(id, personIds);
  if (input.body !== undefined) await saveLinks(db, id, row.body);
  return c.json(row);
});

notesApi.delete('/notes/:id', async (c) => {
  await db.delete(notes).where(eq(notes.id, c.req.param('id')));
  return c.json({ ok: true });
});

/* ---------- Daily notes ---------- */

async function dailyFor(date: string) {
  const [n] = await db.select().from(notes).where(and(eq(notes.kind, 'daily'), eq(notes.date, date)));
  return n ?? null;
}

notesApi.get('/daily/:date', async (c) => {
  const date = dateStr.parse(c.req.param('date'));
  const n = await dailyFor(date);
  // A day without a note yet shows the template; nothing is saved until you write.
  return c.json(n ?? { id: null, kind: 'daily', date, body: await dailyTemplate() });
});

notesApi.put('/daily/:date', async (c) => {
  const date = dateStr.parse(c.req.param('date'));
  const { body } = z.object({ body: z.string().max(500_000) }).parse(await c.req.json());
  const existing = await dailyFor(date);
  const [row] = existing
    ? await db.update(notes).set({ body, updatedAt: new Date() }).where(eq(notes.id, existing.id)).returning()
    : await db.insert(notes).values({ kind: 'daily', date, title: date, body }).returning();
  await saveLinks(db, row.id, body);
  return c.json(row);
});

/** Adds a bullet to a day's note, under the given section when there is one. */
export async function appendJot(date: string, text: string, heading?: string | null) {
  const existing = await dailyFor(date);
  const body = insertUnderHeading(existing?.body ?? (await dailyTemplate()), heading, text);
  const [row] = existing
    ? await db.update(notes).set({ body, updatedAt: new Date() }).where(eq(notes.id, existing.id)).returning()
    : await db.insert(notes).values({ kind: 'daily', date, title: date, body }).returning();
  await saveLinks(db, row.id, body);
  return row;
}

notesApi.post('/daily/:date/jot', async (c) => {
  const date = dateStr.parse(c.req.param('date'));
  const { text, heading } = z.object({ text: z.string().trim().min(1).max(2000), heading: z.string().max(200).nullish() }).parse(await c.req.json());
  return c.json(await appendJot(date, text, heading), 201);
});

/* ---------- People ---------- */

/** YYYY-MM-DD, or --MM-DD without a year. Feb 29 is fine without a year or in a leap year. */
const birthday = z
  .string()
  .regex(/^(\d{4}|-)-(\d{2})-(\d{2})$/)
  .refine((s) => {
    const [y, m, d] = [s.slice(0, s.length - 6), Number(s.slice(-5, -3)), Number(s.slice(-2))];
    const year = y === '-' ? 2000 : Number(y);
    if (y !== '-' && (year < 1900 || year > 2100)) return false;
    const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
    return m >= 1 && m <= 12 && d >= 1 && d <= last;
  }, 'Not a real date');
/** Blank text clears the field. */
const optionalText = z
  .string()
  .trim()
  .max(200)
  .nullable()
  .transform((s) => s || null);

const PersonInput = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['work', 'personal']).optional(),
  body: z.string().max(200_000).optional(),
  birthday: birthday.nullable().optional(),
  title: optionalText.optional(),
  company: optionalText.optional(),
});

notesApi.get('/people', async (c) => {
  const kind = c.req.query('kind');
  const rows = await db
    .select()
    .from(people)
    .where(kind ? eq(people.kind, kind) : undefined)
    .orderBy(asc(people.name));
  return c.json(rows);
});

notesApi.post('/people', async (c) => {
  const input = PersonInput.parse(await c.req.json());
  const [row] = await db.insert(people).values(input).returning();
  return c.json(row, 201);
});

async function giftList(personId: string, create = false) {
  const [l] = await db.select().from(lists).where(and(eq(lists.section, 'gifts'), eq(lists.personId, personId)));
  if (l || !create) return l ?? null;
  const [p] = await db.select().from(people).where(eq(people.id, personId));
  const [row] = await db.insert(lists).values({ name: `Gifts for ${p?.name ?? 'someone'}`, section: 'gifts', personId }).returning();
  return row;
}

notesApi.get('/people/:id', async (c) => {
  const id = c.req.param('id');
  const [p] = await db.select().from(people).where(eq(people.id, id));
  if (!p) return c.json({ error: 'Not found' }, 404);
  const meetings = await db
    .select({ id: notes.id, title: notes.title, date: notes.date, startTime: notes.startTime })
    .from(meetingPeople)
    .innerJoin(notes, eq(meetingPeople.noteId, notes.id))
    .where(eq(meetingPeople.personId, id))
    .orderBy(desc(notes.date));
  const backlinks = await db.execute(
    sql`select id, kind, title, date from notes where id in (select from_id from links where to_id = ${id}) order by updated_at desc`,
  );
  const gl = await giftList(id);
  const gifts = gl ? await db.select().from(listItems).where(eq(listItems.listId, gl.id)).orderBy(asc(listItems.done), desc(listItems.createdAt)) : [];
  return c.json({
    person: p,
    meetings,
    backlinks: (backlinks as unknown as { rows: unknown[] }).rows,
    gifts: { listId: gl?.id ?? null, items: gifts },
  });
});

notesApi.patch('/people/:id', async (c) => {
  const input = PersonInput.partial().parse(await c.req.json());
  const [row] = await db
    .update(people)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(people.id, c.req.param('id')))
    .returning();
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (input.name) {
    await db.update(lists).set({ name: `Gifts for ${row.name}` }).where(eq(lists.personId, row.id));
    await relabelMentions(db, 'person', row.id, row.name);
  }
  return c.json(row);
});

notesApi.delete('/people/:id', async (c) => {
  await db.delete(people).where(eq(people.id, c.req.param('id')));
  return c.json({ ok: true });
});

notesApi.post('/people/:id/gifts', async (c) => {
  const { title } = z.object({ title: z.string().trim().min(1).max(300) }).parse(await c.req.json());
  const gl = await giftList(c.req.param('id'), true);
  const [row] = await db.insert(listItems).values({ listId: gl!.id, title }).returning();
  return c.json(row, 201);
});

/** Gift ideas across everyone, for the People page. */
notesApi.get('/gifts', async (c) => {
  const rows = await db
    .select({ id: listItems.id, title: listItems.title, done: listItems.done, personId: lists.personId, listId: lists.id })
    .from(listItems)
    .innerJoin(lists, eq(listItems.listId, lists.id))
    .where(and(eq(lists.section, 'gifts'), eq(listItems.done, false)));
  return c.json(rows);
});

export async function peopleByIds(ids: string[]) {
  return ids.length ? db.select().from(people).where(inArray(people.id, ids)) : [];
}
