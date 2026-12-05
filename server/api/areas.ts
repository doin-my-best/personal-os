import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.js';
import { areas, notes, tasks } from '../db/schema.js';
import { AREA_CAP, listAreas, requireArea, slugFor } from '../lib/areas.js';
import { nextTaskNumber } from '../lib/numbering.js';
import { clientDate } from '../lib/dates.js';

export const areasApi = new Hono();

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const icon = z.string().regex(/^[a-zA-Z]{1,30}$/);
const name = z.string().trim().min(1).max(40).refine((s) => /[a-z0-9]/i.test(s), 'Give the area a name with a letter or number in it');
/** Names that differ only in case, spaces, or punctuation are the same name (and the same #tag). */
const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Every area with its open top-level task count and note count. */
areasApi.get('/areas', async (c) => {
  const list = await listAreas();
  const open = await db
    .select({ area: tasks.area, n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(and(isNull(tasks.parentId), inArray(tasks.status, ['open', 'waiting'])))
    .groupBy(tasks.area);
  const noteCounts = await db
    .select({ area: notes.area, n: sql<number>`count(*)::int` })
    .from(notes)
    .where(eq(notes.kind, 'note'))
    .groupBy(notes.area);
  return c.json(
    list.map((a) => ({
      ...a,
      open: open.find((r) => r.area === a.id)?.n ?? 0,
      notes: noteCounts.find((r) => r.area === a.id)?.n ?? 0,
    })),
  );
});

areasApi.post('/areas', async (c) => {
  const body = z.object({ name, icon: icon.optional(), color: color.optional(), numbered: z.boolean().optional() }).parse(await c.req.json());
  const list = await listAreas();
  if (list.length >= AREA_CAP) return c.json({ error: `You can have up to ${AREA_CAP} areas for now` }, 400);
  if (list.some((a) => same(a.name, body.name))) return c.json({ error: `There's already an area called ${body.name}` }, 400);
  const id = slugFor(body.name, new Set(list.map((a) => a.id)));
  const [row] = await db
    .insert(areas)
    .values({ id, name: body.name, icon: body.icon ?? 'folder', color: body.color ?? '#6B7280', numbered: body.numbered ?? false, sort: Math.max(-1, ...list.map((a) => a.sort)) + 1 })
    .returning();
  return c.json(row, 201);
});

/** Rename, recolor, new icon, or A-numbers on/off. The id never changes. */
areasApi.patch('/areas/:id', async (c) => {
  const body = z.object({ name: name.optional(), icon: icon.optional(), color: color.optional(), numbered: z.boolean().optional() }).parse(await c.req.json());
  const cur = await requireArea(c.req.param('id'));
  if (body.name) {
    const clash = (await listAreas()).find((a) => a.id !== cur.id && same(a.name, body.name!));
    if (clash) return c.json({ error: `There's already an area called ${body.name}` }, 400);
  }
  const [row] = await db.update(areas).set({ ...body, updatedAt: new Date() }).where(eq(areas.id, cur.id)).returning();
  // Turning A-numbers on numbers the area's open top-level tasks that don't have one yet.
  if (body.numbered && !cur.numbered) {
    const today = clientDate(c.req.query('date'));
    const unnumbered = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.area, cur.id), isNull(tasks.parentId), isNull(tasks.number), inArray(tasks.status, ['open', 'waiting', 'someday'])));
    for (const t of unnumbered) await db.update(tasks).set({ number: await nextTaskNumber(db, today) }).where(eq(tasks.id, t.id));
  }
  return c.json(row);
});

areasApi.put('/areas/order', async (c) => {
  const { ids } = z.object({ ids: z.array(z.string()).max(AREA_CAP) }).parse(await c.req.json());
  for (const [i, id] of ids.entries()) await db.update(areas).set({ sort: i }).where(eq(areas.id, id));
  return c.json({ ok: true });
});

/** Remove an area. Its tasks and notes move to another area first, or to no area. */
areasApi.delete('/areas/:id', async (c) => {
  const cur = await requireArea(c.req.param('id'));
  const moveTo = c.req.query('moveTo') || null;
  if (moveTo === cur.id) return c.json({ error: 'Pick a different area to move things to' }, 400);
  if (moveTo) await requireArea(moveTo);
  await db.update(tasks).set({ area: moveTo, updatedAt: new Date() }).where(eq(tasks.area, cur.id));
  await db.update(notes).set({ area: moveTo, updatedAt: new Date() }).where(eq(notes.area, cur.id));
  await db.delete(areas).where(eq(areas.id, cur.id));
  return c.json({ ok: true, movedTo: moveTo });
});
