import { and, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { db } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { APP_TZ, isDate } from '../lib/dates.js';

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
