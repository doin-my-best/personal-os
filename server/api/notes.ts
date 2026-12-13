import { and, asc, desc, eq, ilike, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.js';
import { already, clientId } from '../lib/clientId.js';
import { type PersonFields, eventPeople, events, listItems, lists, meetingPeople, notes, people, tasks } from '../db/schema.js';
import { dayOf, isDate, todayIn } from '../lib/dates.js';
import { listAreas, requireArea } from '../lib/areas.js';
import { displayName, dueToCatchUp, splitName } from '../lib/people.js';
import { HTTPException } from 'hono/http-exception';
import { relabelMentions, saveLinks } from '../lib/links.js';
import { dailyTemplate, insertUnderHeading } from '../lib/daily.js';

export const notesApi = new Hono();

const dateStr = z.string().refine(isDate, 'Use YYYY-MM-DD');
const time = z.string().regex(/^\d{2}:\d{2}$/);

/** A one-line preview in plain text: a mention or link shows its name (not the id behind it), and markdown marks drop away. */
export function snippet(body: string) {
  return body
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, label?: string) => label ?? target.replace(/^[a-z]+:/, ''))
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/^[ \t]*\[[ xX]\][ \t]*/gm, '')
    .replace(/^#{1,6}[ \t]+/gm, '')
    .replace(/[*_`>]/g, '')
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
  const raw = await c.req.json();
  const id = clientId(raw);
  const prev = await already(notes, id);
  if (prev) return c.json(prev);
  const { personIds, ...input } = NoteInput.parse(raw);
  if (input.area) await requireArea(input.area);
  const [row] = await db
    .insert(notes)
    .values({ kind: input.kind ?? 'note', ...input, ...(id ? { id } : {}) })
    .returning();
  await setPeople(row.id, personIds);
  if (row.body) await saveLinks(db, row.id, row.body);
  return c.json(row, 201);
});

notesApi.get('/notes/:id', async (c) => {
  const id = c.req.param('id');
  const [n] = await db.select().from(notes).where(eq(notes.id, id));
  if (!n) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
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
  if (!row) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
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
  const input = z.object({ body: z.string().max(500_000), base: z.string().max(500_000).optional() }).parse(await c.req.json());
  const existing = await dailyFor(date);
  // If the note changed somewhere else since this editor loaded it (a jot from Shortcuts, another device),
  // keep those lines instead of writing over them.
  const body = existing && input.base !== undefined && existing.body !== input.base ? mergeLines(input.base, existing.body, input.body) : input.body;
  const [row] = existing
    ? await db.update(notes).set({ body, updatedAt: new Date() }).where(eq(notes.id, existing.id)).returning()
    : await db.insert(notes).values({ kind: 'daily', date, title: date, body }).returning();
  await saveLinks(db, row.id, body);
  return c.json(row);
});

/**
 * A gentle three-way merge by line. `mine` (what's being saved) wins, and any line that was added elsewhere
 * (in `theirs` but not in `base`) and isn't already in `mine` is kept, placed right after the line it
 * followed there. Lines removed elsewhere may come back; nothing written is ever lost.
 */
export function mergeLines(base: string, theirs: string, mine: string): string {
  const count = (lines: string[]) => {
    const m = new Map<string, number>();
    for (const l of lines) m.set(l, (m.get(l) ?? 0) + 1);
    return m;
  };
  const baseCount = count(base.split('\n'));
  const mineLines = mine.split('\n');
  const mineCount = count(mineLines);
  const out = [...mineLines];
  let after = -1;
  let first = true;
  for (const line of theirs.split('\n')) {
    const leading = first;
    first = false;
    const inBase = baseCount.get(line) ?? 0;
    const inMine = mineCount.get(line) ?? 0;
    if (inBase > 0) baseCount.set(line, inBase - 1);
    if (inBase === 0 && inMine === 0 && line.trim()) {
      // New elsewhere: tuck it in after the line it came after (or at the end if that's gone).
      const at = after >= 0 ? after + 1 : leading ? 0 : out.length;
      out.splice(at, 0, line);
      after = at;
      continue;
    }
    if (inMine > 0) mineCount.set(line, inMine - 1);
    const i = out.indexOf(line, after + 1);
    if (i >= 0) after = i;
  }
  return out.join('\n');
}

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

const shortText = (max: number) => z.string().trim().max(max);
/** The optional details. Blank text clears one. */
const FieldsInput = z
  .object({
    email: shortText(200),
    phone: shortText(60),
    address: shortText(400),
    nickname: shortText(80),
    pronouns: shortText(40),
    howMet: shortText(400),
    website: shortText(400),
    partner: shortText(120),
    kids: shortText(300),
    dates: z.array(z.object({ label: z.string().trim().min(1).max(60), date: birthday })).max(20),
  })
  .partial();

const PersonInput = z.object({
  firstName: z.string().trim().max(120),
  lastName: z.string().trim().max(120).nullable(),
  /** From before first and last names: split on the last space. */
  name: z.string().trim().min(1).max(200),
  area: z.string().max(60),
  body: z.string().max(200_000),
  birthday: birthday.nullable(),
  title: optionalText,
  /** "Organization" in the app. */
  company: optionalText,
  organization: optionalText,
  fields: FieldsInput,
  keepInTouchWeeks: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(12)]).nullable(),
  lastCaughtUp: dateStr.nullable(),
});
type PersonPatch = Partial<z.infer<typeof PersonInput>>;

/** A friendly 400 from whatever didn't pass. */
function bad(message: string): never {
  throw new HTTPException(400, { message });
}

function parsePerson(raw: unknown): PersonPatch {
  const r = PersonInput.partial().safeParse(raw);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const field = String(issue?.path[0] ?? '');
  const label: Record<string, string> = { email: 'That email', phone: 'That phone number', birthday: 'That birthday', dates: 'One of those dates' };
  bad(`${label[String(issue?.path.at(-1) ?? field)] ?? 'Something there'} doesn’t look right. Check it and try again.`);
}

/** Merge detail changes into what's saved: blank clears, missing keeps. */
function mergeFields(cur: PersonFields, patch: z.infer<typeof FieldsInput> | undefined): PersonFields {
  if (!patch) return cur;
  const out: Record<string, unknown> = { ...cur };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === '' || (Array.isArray(v) && !v.length)) delete out[k];
    else out[k] = v;
  }
  return out as PersonFields;
}

/** The columns a create or update writes, with the display name kept in step. */
function columns(input: PersonPatch, cur?: typeof people.$inferSelect) {
  const out: Partial<typeof people.$inferInsert> = {};
  let first = input.firstName;
  let last = input.lastName;
  if (first === undefined && input.name !== undefined) ({ firstName: first, lastName: last } = splitName(input.name));
  if (first !== undefined) {
    if (!first) bad('Add a first name.');
    out.firstName = first;
  }
  if (last !== undefined) out.lastName = last || null;
  if (first !== undefined || last !== undefined) out.name = displayName(first ?? cur?.firstName ?? '', last !== undefined ? last : cur?.lastName);
  for (const k of ['body', 'birthday', 'title', 'company', 'keepInTouchWeeks', 'lastCaughtUp'] as const) if (input[k] !== undefined) (out as Record<string, unknown>)[k] = input[k];
  if (input.organization !== undefined) out.company = input.organization;
  if (input.fields) out.fields = mergeFields(cur?.fields ?? {}, input.fields);
  return out;
}

notesApi.get('/people', async (c) => c.json(await db.select().from(people).orderBy(asc(people.firstName), asc(people.lastName))));

notesApi.post('/people', async (c) => {
  const raw = await c.req.json();
  const id = clientId(raw);
  const prev = await already(people, id);
  if (prev) return c.json(prev);
  const input = parsePerson(raw);
  if (!(input.firstName ?? input.name ?? '').trim()) bad('Add a first name.');
  // Every person lives in an area. Saves queued from before areas (a name only) go to the first area.
  let area = input.area;
  if (!area && input.name && input.firstName === undefined) area = (await listAreas())[0]?.id;
  if (!area) bad('Pick an area for this person.');
  await requireArea(area);
  const [row] = await db
    .insert(people)
    .values({ name: '', ...columns(input), area, ...(id ? { id } : {}) } as typeof people.$inferInsert)
    .returning();
  return c.json(row, 201);
});

/** Everyone due for a catch up, most overdue first. */
notesApi.get('/people/keep-in-touch', async (c) => {
  const rows = await db
    .select({
      id: people.id,
      name: people.name,
      firstName: people.firstName,
      area: people.area,
      keepInTouchWeeks: people.keepInTouchWeeks,
      lastCaughtUp: people.lastCaughtUp,
      createdAt: people.createdAt,
      lastEvent: sql<string | null>`(select max(e.date) from ${eventPeople} ep join ${events} e on e.id = ep.event_id where ep.person_id = ${people.id} and e.date <= ${todayIn()})`,
    })
    .from(people)
    .where(isNotNull(people.keepInTouchWeeks));
  const due = dueToCatchUp(
    rows.map((r) => ({ ...r, addedOn: dayOf(r.createdAt) })),
    todayIn(),
  );
  return c.json(due.map(({ createdAt: _, ...p }) => p));
});

/** "We caught up": counts as contact today. */
notesApi.post('/people/:id/caught-up', async (c) => {
  const [row] = await db
    .update(people)
    .set({ lastCaughtUp: todayIn(), updatedAt: new Date() })
    .where(eq(people.id, c.req.param('id')))
    .returning();
  if (!row) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
  return c.json(row);
});

notesApi.get('/people/:id', async (c) => {
  const id = c.req.param('id');
  const [p] = await db.select().from(people).where(eq(people.id, id));
  if (!p) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
  const meetings = await db
    .select({ id: notes.id, title: notes.title, date: notes.date, startTime: notes.startTime })
    .from(meetingPeople)
    .innerJoin(notes, eq(meetingPeople.noteId, notes.id))
    .where(eq(meetingPeople.personId, id))
    .orderBy(desc(notes.date));
  const backlinks = await db.execute(
    sql`select id, kind, title, date from notes where id in (select from_id from links where to_id = ${id}) order by updated_at desc`,
  );
  const seen = await db
    .select({ id: events.id, title: events.title, date: events.date, startTime: events.startTime })
    .from(eventPeople)
    .innerJoin(events, eq(eventPeople.eventId, events.id))
    .where(eq(eventPeople.personId, id))
    .orderBy(desc(events.date))
    .limit(50);
  return c.json({
    person: p,
    events: seen,
    meetings,
    backlinks: (backlinks as unknown as { rows: unknown[] }).rows,
  });
});

notesApi.patch('/people/:id', async (c) => {
  const input = parsePerson(await c.req.json());
  const [cur] = await db.select().from(people).where(eq(people.id, c.req.param('id')));
  if (!cur) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
  if (input.area !== undefined) {
    if (!input.area) bad('Pick an area for this person.');
    await requireArea(input.area);
  }
  const set = { ...columns(input, cur), ...(input.area ? { area: input.area } : {}) };
  const [row] = await db
    .update(people)
    .set({ ...set, updatedAt: new Date() })
    .where(eq(people.id, cur.id))
    .returning();
  if (set.name && set.name !== cur.name) await relabelMentions(db, 'person', row.id, row.name);
  return c.json(row);
});

notesApi.delete('/people/:id', async (c) => {
  await db.delete(people).where(eq(people.id, c.req.param('id')));
  return c.json({ ok: true });
});

export async function peopleByIds(ids: string[]) {
  return ids.length ? db.select().from(people).where(inArray(people.id, ids)) : [];
}
