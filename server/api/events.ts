import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.js';
import { already, clientId } from '../lib/clientId.js';
import { eventPeople, events, people } from '../db/schema.js';
import { requireArea } from '../lib/areas.js';
import { isDate } from '../lib/dates.js';
import { relabelMentions, saveLinks } from '../lib/links.js';
import { describeRule, isValidRule } from '../lib/recurrence.js';

/* Your own calendar. Connected calendars are read in calendar.ts; GET /api/events lists both. */

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 13:30');
const day = z.string().refine(isDate, 'Use a date like 2026-12-05');

const EventInput = z.object({
  title: z.string().trim().min(1).max(300),
  date: day,
  endDate: day.nullable().optional(),
  startTime: time.nullable().optional(),
  endTime: time.nullable().optional(),
  location: z.string().trim().max(300).nullable().optional(),
  area: z.string().trim().min(1).max(60).nullable().optional(),
  recurrence: z.string().refine(isValidRule, 'Unknown repeat rule').nullable().optional(),
  until: day.nullable().optional(),
  body: z.string().max(200_000).optional(),
  personIds: z.array(z.string().uuid()).max(100).optional(),
});
type Input = z.infer<typeof EventInput>;

/** All-day events carry no times; an end on the start day isn't a multi-day event. */
function tidy<T extends Partial<Input>>(input: T, cur?: { date: string; startTime: string | null }): T {
  const out = { ...input };
  if (out.startTime === null) out.endTime = null;
  // An end equal to the start is a moment with no end time.
  const start = out.startTime ?? cur?.startTime;
  if (out.endTime && start && out.endTime === start && !out.endDate) out.endTime = null;
  const date = out.date ?? cur?.date;
  if (out.endDate && date && out.endDate <= date) out.endDate = null;
  if (out.recurrence === null) out.until = null;
  for (const k of ['location'] as const) if (out[k] === '') out[k] = null;
  return out;
}

async function setPeople(eventId: string, ids: string[] | undefined) {
  if (!ids) return;
  await db.delete(eventPeople).where(eq(eventPeople.eventId, eventId));
  const unique = [...new Set(ids)];
  if (unique.length) await db.insert(eventPeople).values(unique.map((personId) => ({ eventId, personId }))).onConflictDoNothing();
}

async function eventOut(id: string) {
  const [e] = await db.select().from(events).where(eq(events.id, id)).limit(1);
  if (!e) return null;
  const who = await db
    .select({ id: people.id, name: people.name })
    .from(eventPeople)
    .innerJoin(people, eq(eventPeople.personId, people.id))
    .where(eq(eventPeople.eventId, id));
  const backlinks = await db.execute(
    sql`select id, kind, title, date from notes where id in (select from_id from links where to_id = ${id}) order by updated_at desc`,
  );
  return {
    event: { ...e, repeat: describeRule(e.recurrence) },
    people: who,
    backlinks: (backlinks as unknown as { rows: unknown[] }).rows,
  };
}

export const eventsApi = new Hono();

eventsApi.post('/events', async (c) => {
  const raw = await c.req.json();
  const id = clientId(raw);
  const prev = await already(events, id);
  if (prev) return c.json(prev);
  const { personIds, ...input } = tidy(EventInput.parse(raw));
  if (input.area) await requireArea(input.area);
  const [row] = await db
    .insert(events)
    .values({ ...input, ...(id ? { id } : {}) })
    .returning();
  await setPeople(row.id, personIds);
  if (row.body) await saveLinks(db, row.id, row.body);
  return c.json(row, 201);
});

/** Your own events that have notes, newest first: the Events tab in Notes. */
eventsApi.get('/events/with-notes', async (c) => {
  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      date: events.date,
      startTime: events.startTime,
      area: events.area,
      recurrence: events.recurrence,
      updatedAt: events.updatedAt,
    })
    .from(events)
    .where(sql`length(trim(${events.body})) > 0`)
    .orderBy(sql`${events.date} desc`, sql`${events.startTime} desc nulls last`)
    .limit(300);
  return c.json(rows);
});

eventsApi.get('/events/:id{[0-9a-fA-F-]{36}}', async (c) => {
  const out = await eventOut(c.req.param('id'));
  return out ? c.json(out) : c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
});

eventsApi.patch('/events/:id{[0-9a-fA-F-]{36}}', async (c) => {
  const id = c.req.param('id');
  const [cur] = await db.select().from(events).where(eq(events.id, id)).limit(1);
  if (!cur) return c.json({ error: 'We couldn’t find that. It may have been deleted.' }, 404);
  const { personIds, ...input } = tidy(EventInput.partial().parse(await c.req.json()), cur);
  if (input.area) await requireArea(input.area);
  const [row] = await db
    .update(events)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(events.id, id))
    .returning();
  if (input.title !== undefined && input.title !== cur.title) await relabelMentions(db, 'event', id, row.title);
  await setPeople(id, personIds);
  if (input.body !== undefined) await saveLinks(db, id, row.body);
  return c.json(row);
});

eventsApi.delete('/events/:id{[0-9a-fA-F-]{36}}', async (c) => {
  await db.delete(events).where(eq(events.id, c.req.param('id')));
  return c.json({ ok: true });
});
