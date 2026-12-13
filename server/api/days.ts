import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { db } from '../db/client.js';
import { areas, tasks } from '../db/schema.js';
import { appTz, isDate } from '../lib/dates.js';
import { STEP_CAP, STEP_WEIGHT, UNPLANNED_WEIGHT, progressOf, sharesOf } from '../lib/progress.js';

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
    .where(and(eq(tasks.status, 'done'), sql`(${tasks.completedAt} at time zone ${appTz()})::date = ${date}::date`))
    .orderBy(tasks.completedAt);
}

/** What got done on a date: the dots on the day line. */
daysApi.get('/days/:date/done', async (c) => c.json(await doneOn(dateParam(c.req.param('date')))));

/** Neutral color for work that has no area. */
const NO_AREA = '#9C9A92';

/**
 * How far along today's plan is, and which areas the work came from: what the day line's timeline styles
 * draw. Tasks only (habits have their own streaks). See server/lib/progress.ts for how it's counted.
 */
export async function progressOn(date: string) {
  const parent = alias(tasks, 'parent');
  const completedOn = sql`(${tasks.completedAt} at time zone ${appTz()})::date = ${date}::date`;
  const [done, open, stepCounts, areaRows] = await Promise.all([
    // Finished today: done items, plus repeating ones that rolled forward today.
    db
      .select({
        id: tasks.id,
        parentId: tasks.parentId,
        dueDate: tasks.dueDate,
        startDate: tasks.startDate,
        recurrence: tasks.recurrence,
        area: sql<string | null>`coalesce(${tasks.area}, ${parent.area})`,
      })
      .from(tasks)
      .leftJoin(parent, eq(tasks.parentId, parent.id))
      .where(and(completedOn, or(eq(tasks.status, 'done'), isNotNull(tasks.recurrence)))),
    // Still on today's plan.
    db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(isNull(tasks.parentId), eq(tasks.status, 'open'), eq(tasks.dueDate, date))),
    // Steps on today's open tasks: how far along each one is.
    db
      .select({ parentId: parent.id, total: sql<number>`count(*)::int`, done: sql<number>`count(*) filter (where ${tasks.status} = 'done')::int` })
      .from(tasks)
      .innerJoin(parent, eq(tasks.parentId, parent.id))
      .where(and(isNull(parent.parentId), eq(parent.status, 'open'), eq(parent.dueDate, date)))
      .groupBy(parent.id),
    db.select({ id: areas.id, color: areas.color }).from(areas),
  ]);

  const top = done.filter((r) => !r.parentId);
  const steps = done.filter((r) => r.parentId);
  // A repeating task rolls its date forward when it's done, so having repeated counts as having been planned.
  // Something you were working toward (started, not yet due) counts as planned too.
  const planned = (r: (typeof done)[number]) =>
    r.dueDate === date || !!r.recurrence || (!!r.startDate && r.startDate <= date && !!r.dueDate && r.dueDate > date);
  const plannedDone = top.filter(planned).length;
  const unplannedDone = top.length - plannedDone;
  const doneIds = new Set(top.map((r) => r.id));
  const openIds = new Set(open.map((r) => r.id));
  // Steps that count on their own: not already counted through a finished task or an open planned task.
  const looseSteps = steps.filter((r) => !doneIds.has(r.parentId!) && !openIds.has(r.parentId!)).length;
  const partial = stepCounts.reduce((sum, r) => sum + (r.total ? (r.done / r.total) * STEP_CAP : 0), 0);

  const parts = {
    planned: open.length + plannedDone,
    credit: plannedDone + partial + UNPLANNED_WEIGHT * (unplannedDone + STEP_WEIGHT * looseSteps),
    extra: unplannedDone + STEP_WEIGHT * looseSteps,
  };

  // The mix: which areas the work came from. A step counts a quarter (unless its task is done too).
  const work = new Map<string | null, number>();
  for (const r of top) work.set(r.area, (work.get(r.area) ?? 0) + 1);
  for (const r of steps) if (!doneIds.has(r.parentId!)) work.set(r.area, (work.get(r.area) ?? 0) + STEP_WEIGHT);
  const { total, mix } = sharesOf(work);
  const colors = new Map(areaRows.map((a) => [a.id, a.color]));

  return {
    progress: progressOf(parts),
    ...parts,
    done: top.length,
    work: total,
    mix: mix.map((m) => ({ id: m.id, color: m.id ? (colors.get(m.id) ?? NO_AREA) : NO_AREA, share: m.share })),
  };
}

/** How far along today's plan is, and the area mix of what got done. */
daysApi.get('/days/:date/progress', async (c) => c.json(await progressOn(dateParam(c.req.param('date')))));
