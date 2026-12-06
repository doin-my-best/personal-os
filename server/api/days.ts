import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { db } from '../db/client.js';
import { days, tasks } from '../db/schema.js';
import { APP_TZ, addDays, isDate } from '../lib/dates.js';

export const daysApi = new Hono();

function dateParam(d: string) {
  if (!isDate(d)) throw new HTTPException(400, { message: 'Use a date like 2026-12-05' });
  return d;
}

/** Actions finished on a date (in the app's time zone), earliest first. Steps carry their action's area. */
async function doneOn(date: string) {
  const parent = alias(tasks, 'parent');
  return db
    .select({
      id: tasks.id,
      title: tasks.title,
      area: sql<string | null>`coalesce(${tasks.area}, ${parent.area})`,
      completedAt: tasks.completedAt,
    })
    .from(tasks)
    .leftJoin(parent, eq(tasks.parentId, parent.id))
    .where(and(eq(tasks.status, 'done'), sql`(${tasks.completedAt} at time zone ${APP_TZ})::date = ${date}::date`))
    .orderBy(tasks.completedAt);
}

/** What got done on a date: the dots on the day line. */
daysApi.get('/days/:date/done', async (c) => c.json(await doneOn(dateParam(c.req.param('date')))));

/** Closed days, newest first. */
daysApi.get('/days', async (c) => c.json(await db.select().from(days).orderBy(desc(days.date)).limit(400)));

/** Whether a date has been closed. */
daysApi.get('/days/:date', async (c) => {
  const date = dateParam(c.req.param('date'));
  const [row] = await db.select().from(days).where(eq(days.date, date));
  return c.json({ date, closed: row ?? null });
});

/** "That'll do": move the chosen open actions to tomorrow and close the day. */
daysApi.post('/days/:date/close', async (c) => {
  const date = dateParam(c.req.param('date'));
  const body = z
    .object({ move: z.array(z.string().uuid()).max(500).default([]), wentWell: z.string().trim().max(500).default('') })
    .parse(await c.req.json());
  const moved = body.move.length
    ? await db
        .update(tasks)
        .set({ dueDate: addDays(date, 1), updatedAt: new Date() })
        .where(and(inArray(tasks.id, body.move), inArray(tasks.status, ['open', 'waiting'])))
        .returning({ id: tasks.id })
    : [];
  const doneCount = (await doneOn(date)).length;
  const values = { date, closedAt: new Date(), wentWell: body.wentWell, doneCount };
  const [row] = await db
    .insert(days)
    .values(values)
    .onConflictDoUpdate({ target: days.date, set: { closedAt: values.closedAt, wentWell: values.wentWell, doneCount } })
    .returning();
  return c.json({ day: row, moved: moved.map((m) => m.id) });
});

/** Reopen a closed day. Actions already moved to tomorrow stay there. */
daysApi.delete('/days/:date/close', async (c) => {
  const date = dateParam(c.req.param('date'));
  await db.delete(days).where(eq(days.date, date));
  return c.json({ ok: true });
});
