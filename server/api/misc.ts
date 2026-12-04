import { and, asc, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, requireAuthOrCaptureToken } from '../auth.js';
import { db } from '../db/client.js';
import { habitLogs, habits, listItems, lists, notes, people, projects, tasks } from '../db/schema.js';
import { parseCapture } from '../lib/capture.js';
import { clientDate, isDate } from '../lib/dates.js';
import { resolveLink } from '../lib/links.js';
import { getCaptureToken, getSetting, setSetting } from '../lib/settings.js';
import { syncVault, vaultStatus } from '../export/vault.js';
import { appendJot } from './notes.js';

export const misc = new Hono();

/* ---------- Lists (hobbies, groceries, custom) ---------- */

misc.get('/lists', requireAuth, async (c) => {
  const section = c.req.query('section');
  const rows = await db
    .select()
    .from(lists)
    .where(section ? eq(lists.section, section) : inArray(lists.section, ['hobbies', 'home']))
    .orderBy(asc(lists.sort), asc(lists.createdAt));
  const ids = rows.map((r) => r.id);
  const itemRows = ids.length
    ? await db.select().from(listItems).where(inArray(listItems.listId, ids)).orderBy(asc(listItems.done), desc(listItems.createdAt))
    : [];
  return c.json(rows.map((l) => ({ ...l, items: itemRows.filter((i) => i.listId === l.id) })));
});

misc.post('/lists', requireAuth, async (c) => {
  const input = z.object({ name: z.string().trim().min(1).max(100), section: z.enum(['hobbies', 'home']) }).parse(await c.req.json());
  const [row] = await db.insert(lists).values(input).returning();
  return c.json(row, 201);
});

misc.patch('/lists/:id', requireAuth, async (c) => {
  const input = z.object({ name: z.string().trim().min(1).max(100) }).parse(await c.req.json());
  const [row] = await db.update(lists).set(input).where(eq(lists.id, c.req.param('id'))).returning();
  return c.json(row);
});

misc.delete('/lists/:id', requireAuth, async (c) => {
  await db.delete(lists).where(eq(lists.id, c.req.param('id')));
  return c.json({ ok: true });
});

misc.post('/lists/:id/items', requireAuth, async (c) => {
  const { title } = z.object({ title: z.string().trim().min(1).max(300) }).parse(await c.req.json());
  const [row] = await db.insert(listItems).values({ listId: c.req.param('id'), title }).returning();
  return c.json(row, 201);
});

misc.post('/lists/:id/clear-done', requireAuth, async (c) => {
  await db.delete(listItems).where(and(eq(listItems.listId, c.req.param('id')), eq(listItems.done, true)));
  return c.json({ ok: true });
});

misc.patch('/list-items/:id', requireAuth, async (c) => {
  const input = z.object({ title: z.string().trim().min(1).max(300).optional(), done: z.boolean().optional() }).parse(await c.req.json());
  const [row] = await db
    .update(listItems)
    .set({ ...input, ...(input.done === undefined ? {} : { doneAt: input.done ? new Date() : null }) })
    .where(eq(listItems.id, c.req.param('id')))
    .returning();
  return c.json(row);
});

misc.delete('/list-items/:id', requireAuth, async (c) => {
  await db.delete(listItems).where(eq(listItems.id, c.req.param('id')));
  return c.json({ ok: true });
});

/* ---------- Habits ---------- */

const HabitInput = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['check', 'count']).optional(),
  target: z.number().int().min(1).max(100).optional(),
  sort: z.number().int().optional(),
  archived: z.boolean().optional(),
});

misc.get('/habits', requireAuth, async (c) => c.json(await db.select().from(habits).orderBy(asc(habits.sort), asc(habits.name))));

misc.post('/habits', requireAuth, async (c) => {
  const input = HabitInput.parse(await c.req.json());
  const [row] = await db.insert(habits).values(input).returning();
  return c.json(row, 201);
});

misc.patch('/habits/:id', requireAuth, async (c) => {
  const input = HabitInput.partial().parse(await c.req.json());
  const [row] = await db.update(habits).set(input).where(eq(habits.id, c.req.param('id'))).returning();
  return c.json(row);
});

misc.delete('/habits/:id', requireAuth, async (c) => {
  await db.delete(habits).where(eq(habits.id, c.req.param('id')));
  return c.json({ ok: true });
});

misc.put('/habits/:id/log', requireAuth, async (c) => {
  const { date, value } = z
    .object({ date: z.string().refine(isDate), value: z.number().int().min(0).max(100) })
    .parse(await c.req.json());
  const habitId = c.req.param('id');
  if (value === 0) await db.delete(habitLogs).where(and(eq(habitLogs.habitId, habitId), eq(habitLogs.date, date)));
  else
    await db
      .insert(habitLogs)
      .values({ habitId, date, value })
      .onConflictDoUpdate({ target: [habitLogs.habitId, habitLogs.date], set: { value } });
  return c.json({ ok: true });
});

/* ---------- Search ---------- */

misc.get('/search', requireAuth, async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  if (!q) return c.json([]);
  const like = `%${q}%`;
  const [p, t, n, ppl, li] = await Promise.all([
    db
      .select()
      .from(projects)
      .where(sql`(${projects.title} ilike ${like} or ${projects.number} ilike ${like})`)
      .orderBy(asc(projects.status))
      .limit(8),
    db
      .select({ id: tasks.id, title: tasks.title, status: tasks.status, projectId: tasks.projectId, area: tasks.area })
      .from(tasks)
      .where(and(ilike(tasks.title, like), inArray(tasks.status, ['open', 'waiting', 'someday'])))
      .limit(8),
    db
      .select({ id: notes.id, title: notes.title, kind: notes.kind, date: notes.date })
      .from(notes)
      .where(sql`(${notes.title} ilike ${like} or ${notes.body} ilike ${like})`)
      .orderBy(desc(notes.updatedAt))
      .limit(8),
    db.select().from(people).where(ilike(people.name, like)).limit(6),
    db
      .select({ id: listItems.id, title: listItems.title, listId: listItems.listId, listName: lists.name, section: lists.section, personId: lists.personId })
      .from(listItems)
      .innerJoin(lists, eq(listItems.listId, lists.id))
      .where(and(ilike(listItems.title, like), eq(listItems.done, false)))
      .limit(6),
  ]);
  return c.json([
    ...p.map((x) => ({ type: 'project', id: x.id, title: x.number ? `${x.number} ${x.title}` : x.title, sub: x.area, done: x.status === 'done' })),
    ...t.map((x) => ({ type: 'task', id: x.id, title: x.title, sub: x.area ?? 'task', projectId: x.projectId })),
    ...n.map((x) => ({ type: 'note', id: x.id, title: x.title || x.date || 'Untitled', sub: x.kind })),
    ...ppl.map((x) => ({ type: 'person', id: x.id, title: x.name, sub: x.kind })),
    ...li.map((x) => ({ type: 'listItem', id: x.id, title: x.title, sub: x.listName, listId: x.listId, personId: x.personId, section: x.section })),
  ]);
});

misc.get('/resolve', requireAuth, async (c) => {
  const text = (c.req.query('text') ?? '').trim();
  return c.json(text ? await resolveLink(db, text) : null);
});

/* ---------- Quick capture (also used by the iOS Shortcut) ---------- */

misc.post('/capture', requireAuthOrCaptureToken, async (c) => {
  const body = z
    .object({ text: z.string().trim().min(1).max(5000), date: z.string().optional(), jot: z.boolean().optional() })
    .parse(await c.req.json());
  const today = clientDate(body.date);
  if (body.jot) {
    await appendJot(today, body.text);
    return c.json({ kind: 'jot', date: today }, 201);
  }
  const parsed = parseCapture(body.text, today);
  if (parsed.kind === 'list') {
    let [l] = await db.select().from(lists).where(and(eq(lists.name, parsed.list), inArray(lists.section, ['hobbies', 'home'])));
    if (!l) [l] = await db.insert(lists).values({ name: parsed.list, section: parsed.list === 'Groceries' ? 'home' : 'hobbies' }).returning();
    const [row] = await db.insert(listItems).values({ listId: l.id, title: parsed.title }).returning();
    return c.json({ kind: 'list', list: l.name, listId: l.id, item: row }, 201);
  }
  if (parsed.kind === 'note') {
    const [row] = await db.insert(notes).values({ kind: 'note', title: parsed.title, body: '' }).returning();
    return c.json({ kind: 'note', note: row }, 201);
  }
  const [row] = await db
    .insert(tasks)
    .values({ title: parsed.title, area: parsed.area, dueDate: parsed.dueDate, flagged: parsed.flagged })
    .returning();
  return c.json({ kind: 'task', task: row }, 201);
});

/* ---------- Settings and markdown mirror ---------- */

misc.get('/settings', requireAuth, async (c) => {
  return c.json({
    accent: await getSetting('accent', '#1F6F68'),
    theme: await getSetting('theme', 'system'),
    captureToken: await getCaptureToken(),
    vault: await vaultStatus(),
  });
});

misc.patch('/settings', requireAuth, async (c) => {
  const input = z
    .object({
      accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      theme: z.enum(['system', 'light', 'dark']).optional(),
    })
    .parse(await c.req.json());
  for (const [k, v] of Object.entries(input)) await setSetting(k, v);
  return c.json({ ok: true });
});

misc.post('/settings/capture-token/rotate', requireAuth, async (c) => {
  await setSetting('captureToken', null);
  return c.json({ captureToken: await getCaptureToken() });
});

misc.post('/vault/sync', requireAuth, async (c) => {
  const result = await syncVault({ force: true });
  return c.json(result, result.ok ? 200 : 500);
});
