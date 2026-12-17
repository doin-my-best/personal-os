import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { PERSON_FIELDS } from '../lib/people.js';
import { requireAuth, requireAuthOrCaptureToken } from '../auth.js';
import { currentTenant, isTimeZone } from '../db/tenant.js';
import { accountSince, owner } from '../lib/accounts.js';
import { db } from '../db/client.js';
import { already, clientId } from '../lib/clientId.js';
import { events, habitLogs, habits, listItems, lists, notes, people, tasks } from '../db/schema.js';
import { parseCapture } from '../lib/capture.js';
import { listAreas, requireArea } from '../lib/areas.js';
import { dailyTemplate } from '../lib/daily.js';
import { MAX_HISTORY, habitViews } from '../lib/habits.js';
import { appTz, clientDate, isDate } from '../lib/dates.js';
import { resolveLink } from '../lib/links.js';
import { getCaptureToken, getSetting, setSetting, withSettings } from '../lib/settings.js';
import { syncVault, vaultStatus } from '../export/vault.js';
import { createTask } from './items.js';
import { isValidRule } from '../lib/recurrence.js';
import { APP_ICON_IDS } from '../../src/features/looks/icons.js';
import { TAB_IDS } from '../../src/features/tabIds.js';
import { STATUS_LABEL_MAX, STATUS_MAX, taskOptions } from '../../src/lib/taskOptions.js';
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
  const raw = await c.req.json();
  const id = clientId(raw);
  const prev = await already(lists, id);
  if (prev) return c.json(prev);
  const input = z.object({ name: z.string().trim().min(1).max(100), section: z.enum(['hobbies', 'home']) }).parse(raw);
  const [row] = await db
    .insert(lists)
    .values({ ...input, ...(id ? { id } : {}) })
    .returning();
  return c.json(row, 201);
});

/** Save a new order for lists: ids in the order they should appear. */
misc.post('/lists/reorder', requireAuth, async (c) => {
  const { ids } = z.object({ ids: z.array(z.string().uuid()).max(200) }).parse(await c.req.json());
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.update(lists).set({ sort: i }).where(eq(lists.id, id));
  });
  return c.json({ ok: true });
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
  const raw = await c.req.json();
  const id = clientId(raw);
  const prev = await already(listItems, id);
  if (prev) return c.json(prev);
  const { title } = z.object({ title: z.string().trim().min(1).max(300) }).parse(raw);
  const [row] = await db
    .insert(listItems)
    .values({ listId: c.req.param('id'), title, ...(id ? { id } : {}) })
    .returning();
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
  unit: z.string().trim().max(24).optional(),
  // Weekday bits, Sunday = 1 ... Saturday = 64. At least one day.
  days: z.number().int().min(1).max(127).optional(),
  area: z.string().nullable().optional(),
  note: z.string().max(280).optional(),
  sort: z.number().int().optional(),
  archived: z.boolean().optional(),
});

/** Every habit, hidden ones too, with today's value and streaks (current and best). */
misc.get('/habits', requireAuth, async (c) => {
  // ?history=112 adds that many days of values per habit, for the Habits page's grids.
  const history = Math.min(MAX_HISTORY, Math.max(0, Number(c.req.query('history')) || 0));
  return c.json(await habitViews(clientDate(c.req.query('date')), { includeArchived: true, history }));
});

/** Save a new order: ids in the order they should appear. */
misc.post('/habits/reorder', requireAuth, async (c) => {
  const { ids } = z.object({ ids: z.array(z.string().uuid()).max(200) }).parse(await c.req.json());
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.update(habits).set({ sort: i }).where(eq(habits.id, id));
  });
  return c.json({ ok: true });
});

misc.post('/habits', requireAuth, async (c) => {
  const raw = await c.req.json();
  const id = clientId(raw);
  const prev = await already(habits, id);
  if (prev) return c.json(prev);
  const input = HabitInput.parse(raw);
  if (input.area) await requireArea(input.area);
  const [row] = await db
    .insert(habits)
    .values({ ...input, ...(id ? { id } : {}) })
    .returning();
  return c.json(row, 201);
});

misc.patch('/habits/:id', requireAuth, async (c) => {
  const input = HabitInput.partial().parse(await c.req.json());
  if (input.area) await requireArea(input.area);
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
  const [t, n, ppl, li] = await Promise.all([
    db
      .select({ id: tasks.id, title: tasks.title, number: tasks.number, status: tasks.status, area: tasks.area, parentId: tasks.parentId })
      .from(tasks)
      .where(and(sql`(${tasks.title} ilike ${like} or ${tasks.number} ilike ${like})`, inArray(tasks.status, ['open', 'waiting', 'someday', 'done'])))
      .orderBy(sql`case when ${tasks.status} = 'done' then 1 else 0 end`, desc(tasks.number), desc(tasks.updatedAt))
      .limit(10),
    db
      .select({ id: notes.id, title: notes.title, kind: notes.kind, date: notes.date })
      .from(notes)
      .where(sql`(${notes.title} ilike ${like} or ${notes.body} ilike ${like})`)
      .orderBy(desc(notes.updatedAt))
      .limit(8),
    db
      .select()
      .from(people)
      .where(or(ilike(people.name, like), ilike(people.company, like), ilike(people.title, like), ilike(sql`${people.fields}->>'nickname'`, like), ilike(sql`${people.fields}->>'email'`, like)))
      .limit(6),
    db
      .select({ id: listItems.id, title: listItems.title, listId: listItems.listId, listName: lists.name, section: lists.section, personId: lists.personId })
      .from(listItems)
      .innerJoin(lists, eq(listItems.listId, lists.id))
      .where(and(ilike(listItems.title, like), inArray(lists.section, ['hobbies', 'home']), or(eq(lists.section, 'hobbies'), eq(listItems.done, false))))
      .limit(6),
  ]);
  return c.json([
    ...t.map((x) => ({
      type: 'task',
      id: x.id,
      title: x.number ? `${x.number} ${x.title}` : x.title,
      sub: x.status === 'done' ? 'done' : x.parentId ? 'sub-task' : (x.area ?? 'inbox'),
    })),
    ...n.map((x) => ({ type: 'note', id: x.id, title: x.title || x.date || 'Untitled', sub: x.kind })),
    ...ppl.map((x) => ({ type: 'person', id: x.id, title: x.name, sub: [x.title, x.company].filter(Boolean).join(' · ') || 'Person' })),
    ...li.map((x) => ({ type: 'listItem', id: x.id, title: x.title, sub: x.listName, listId: x.listId, personId: x.personId, section: x.section })),
  ]);
});

/**
 * What @ offers. Object types live in one list, so a new type later means one more entry here.
 * Empty query: what you touched most recently. A leading type word filters ("person rob", "meeting").
 */
const MENTION_TYPES = {
  task: ['action', 'actions', 'task', 'tasks'],
  person: ['person', 'people'],
  event: ['event', 'events'],
  meeting: ['meeting', 'meetings'],
  note: ['note', 'notes'],
  daily: ['daily', 'day'],
} as const;
type MentionType = keyof typeof MENTION_TYPES;

misc.get('/mentions', requireAuth, async (c) => {
  let q = (c.req.query('q') ?? '').trim();
  let only: MentionType | null = null;
  const [first, ...rest] = q.split(/\s+/);
  for (const [type, words] of Object.entries(MENTION_TYPES) as [MentionType, readonly string[]][]) {
    if ((words as readonly string[]).includes(first?.toLowerCase())) {
      only = type;
      q = rest.join(' ');
    }
  }
  const like = `%${q}%`;
  const want = (t: MentionType) => !only || only === t;
  const noteKinds = (['meeting', 'note', 'daily'] as const).filter((k) => want(k));
  const [t, n, ppl, ev] = await Promise.all([
    want('task')
      ? db
          .select({ id: tasks.id, title: tasks.title, number: tasks.number, area: tasks.area, status: tasks.status })
          .from(tasks)
          .where(and(q ? sql`(${tasks.title} ilike ${like} or ${tasks.number} ilike ${like})` : sql`true`, ne(tasks.status, 'dropped')))
          .orderBy(sql`case when ${tasks.status} = 'done' then 1 else 0 end`, desc(tasks.updatedAt))
          .limit(8)
      : [],
    noteKinds.length
      ? db
          .select({ id: notes.id, title: notes.title, kind: notes.kind, date: notes.date })
          .from(notes)
          .where(and(inArray(notes.kind, noteKinds), q ? sql`(${notes.title} ilike ${like} or ${notes.date}::text ilike ${like})` : sql`true`))
          .orderBy(desc(notes.updatedAt))
          .limit(8)
      : [],
    want('person')
      ? db
          .select()
          .from(people)
          .where(q ? or(ilike(people.name, like), ilike(people.company, like)) : sql`true`)
          .orderBy(desc(people.updatedAt))
          .limit(8)
      : [],
    want('event')
      ? db
          .select({ id: events.id, title: events.title, date: events.date })
          .from(events)
          .where(q ? ilike(events.title, like) : sql`true`)
          .orderBy(desc(events.updatedAt))
          .limit(8)
      : [],
  ]);
  const lower = q.toLowerCase();
  const groups = [
    t.map((x) => ({ type: 'task', kind: 'task', id: x.id, label: x.title, sub: x.status === 'done' ? 'done' : (x.area ?? 'no area') })),
    ppl.map((x) => ({ type: 'person', kind: 'person', id: x.id, label: x.name, sub: [x.title, x.company].filter(Boolean).join(' · ') || 'person' })),
    ev.map((x) => ({ type: 'event', kind: 'event', id: x.id, label: x.title, sub: `event · ${x.date}` })),
    n.map((x) => ({ type: 'note', kind: x.kind, id: x.id, label: x.title || x.date || 'Untitled', sub: x.kind === 'note' ? 'note' : `${x.kind}${x.date ? ` · ${x.date}` : ''}` })),
  ];
  // Names that start with what you typed first; then take turns across types so no one type crowds the list.
  const starts = (h: { label: string }) => !!lower && h.label.toLowerCase().replace(/^a\d{6}\s/, '').startsWith(lower);
  const out = groups.flat().filter(starts);
  for (let i = 0; out.length < 8 && groups.some((g) => i < g.length); i++) for (const g of groups) if (g[i] && !out.includes(g[i])) out.push(g[i]);
  return c.json(out.slice(0, 8));
});

misc.get('/resolve', requireAuth, async (c) => {
  const text = (c.req.query('text') ?? '').trim();
  return c.json(text ? await resolveLink(db, text) : null);
});

/* ---------- Quick capture (also used by the iOS Shortcut) ---------- */

misc.post('/capture', requireAuthOrCaptureToken, async (c) => {
  const body = z
    .object({
      text: z.string().trim().min(1).max(5000),
      kind: z.enum(['task', 'note', 'meeting', 'jot']).optional(),
      date: z.string().optional(),
      jot: z.boolean().optional(),
      heading: z.string().max(200).nullish(),
      area: z.string().trim().min(1).max(60).nullable().optional(),
      dueDate: z.string().refine(isDate).nullable().optional(),
      parentId: z.string().uuid().nullable().optional(),
      meetingDate: z.string().refine(isDate).optional(),
      startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
      endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
      id: z.string().uuid().optional(),
      // From the add sheet's extra row (each one only when it's turned on in Settings › Tasks).
      flagged: z.boolean().optional(),
      startDate: z.string().refine(isDate).nullable().optional(),
      recurrence: z.string().max(60).refine(isValidRule, 'Unknown repeat rule').nullable().optional(),
    })
    .parse(await c.req.json());
  const today = clientDate(body.date ?? c.req.query('date'));
  const id = body.id;
  // Sent twice over a bad signal: answer with what the first one made.
  if (id) {
    const t = await already(tasks, id);
    if (t) return c.json({ kind: 'task', task: t });
    const n = await already(notes, id);
    if (n) return c.json({ kind: n.kind, note: n });
    const li = await already(listItems, id);
    if (li) {
      const [l] = await db.select().from(lists).where(eq(lists.id, String(li.listId)));
      return c.json({ kind: 'list', list: l?.name ?? '', listId: li.listId, item: li });
    }
  }
  const withId = id ? { id } : {};
  const kind = body.jot ? 'jot' : body.kind;

  if (kind === 'jot') {
    await appendJot(today, body.text, body.heading);
    return c.json({ kind: 'jot', date: today }, 201);
  }
  if (kind === 'note' || kind === 'meeting') {
    if (body.area) await requireArea(body.area);
    const [row] = await db
      .insert(notes)
      .values(
        kind === 'meeting'
          ? { kind, title: body.text, date: body.meetingDate ?? today, startTime: body.startTime ?? null, endTime: body.endTime ?? null, ...withId }
          : { kind, title: body.text, body: '', ...(body.area ? { area: body.area } : {}), ...withId },
      )
      .returning();
    return c.json({ kind, note: row }, 201);
  }

  if (body.area) await requireArea(body.area);
  const parsed = parseCapture(body.text, today, await listAreas());
  if (parsed.kind === 'list') {
    let [l] = await db.select().from(lists).where(and(eq(lists.name, parsed.list), inArray(lists.section, ['hobbies', 'home'])));
    if (!l) [l] = await db.insert(lists).values({ name: parsed.list, section: parsed.list === 'Groceries' ? 'home' : 'hobbies' }).returning();
    const [row] = await db
      .insert(listItems)
      .values({ listId: l.id, title: parsed.title, ...withId })
      .returning();
    return c.json({ kind: 'list', list: l.name, listId: l.id, item: row }, 201);
  }
  if (parsed.kind === 'note') {
    const [row] = await db
      .insert(notes)
      .values({ kind: 'note', title: parsed.title, body: '', ...withId })
      .returning();
    return c.json({ kind: 'note', note: row }, 201);
  }
  const task = await createTask(
    {
      title: parsed.title,
      parentId: body.parentId ?? null,
      area: body.area !== undefined ? body.area : parsed.area,
      // No date anywhere: Settings › Tasks › New tasks says whether it lands on today.
      dueDate:
        body.dueDate !== undefined
          ? body.dueDate
          : (parsed.dueDate ?? (!body.parentId && taskOptions(await getSetting('tasks', null)).newTaskDate === 'today' ? today : null)),
      dueTime: parsed.dueTime,
      flagged: body.flagged || parsed.flagged,
      ...(body.startDate ? { startDate: body.startDate } : {}),
      ...(body.recurrence ? { recurrence: body.recurrence } : {}),
    },
    today,
    id,
  );
  return c.json({ kind: 'task', task }, 201);
});

/* ---------- Settings and markdown mirror ---------- */

export const HEADER_FONTS = [
  'quicksand',
  'montserrat',
  'nunito',
  'manrope',
  'inter',
  'dmsans',
  'figtree',
  'outfit',
  'rajdhani',
  'techmono',
  'jost',
  'cinzel',
  'michroma',
  'cinzeldeco',
  'cormorant',
  'pressstart',
  'pixelify',
  'metamorphous',
  'dotgothic',
  'archivoblack',
  'stencil',
] as const;
/** Theme presets (see src/features/looks/themes.ts). */
export const PRESET_IDS = [
  'paper',
  'night',
  'sage',
  'dusk',
  'sunrise',
  'ocean',
  'moss',
  'mono',
  'neon',
  'tracker',
  'pastel',
  'parchment',
  'antigrav',
  'crystal',
  'hellforge',
  'campgold',
  'nightvision',
  'pocket',
  'systemgray',
  'hudson',
  'shire',
  'peony',
  'lilac',
  'rosegold',
  'spiral',
  'kida',
  // The Doin' More pack, and the theme maker's own.
  'ember',
  'lagoon',
  'orchard',
  'velvet',
  'custom',
] as const;
export const BODY_FONTS = ['inter', 'dmsans', 'figtree', 'outfit', 'system', 'serif', 'rajdhani', 'techmono', 'jost', 'dotgothic', 'zillaslab'] as const;
/** Sections of the Today screen, in their default order. */
/** Today's built-in sections, shown by default. */
const TODAY_CORE = ['weather', 'schedule', 'tasks', 'waiting', 'done', 'daily', 'habits'] as const;
/** Optional widgets people can add to Today; off until switched on. */
const TODAY_WIDGETS = ['notes', 'recap', 'people', 'hobbies', 'catchup', 'upcoming', 'keepintouch', 'shortcuts', 'countdown', 'countup'] as const;
/** Features you can switch off entirely; off means gone from Today, the menus, and the + sheet. */
export const FEATURE_IDS = ['people', 'habits', 'groceries', 'hobbies', 'weather', 'recap', 'collection', 'breather', 'daybreak', 'startdates'] as const;
/** The little icon-only buttons a Shortcuts tile can hold. */
const SHORTCUT_IDS = ['search', 'newnote', 'groceries', 'breather', 'recap', 'collection', 'catchup', 'weather', 'people', 'hobbies', 'habits'] as const;
export const TODAY_MODULES = [...TODAY_CORE, ...TODAY_WIDGETS] as const;

/** The span the day line runs across, on the half hour. The day can end as late as midnight (24:00). */
const DAY_START = '06:00';
const DAY_END = '24:00';
const halfHour = z.string().regex(/^(([01]\d|2[0-3]):(00|30)|24:00)$/, 'Use a time on the hour or half hour');
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** Every setting the settings answer reads, fetched in a single query rather than one after another. */
const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const FINISH_IDS = ['pop', 'confetti', 'ripple', 'bloom', 'sparkle', 'stamp', 'wave', 'firework'] as const;

const SETTINGS_READ = [
  'customTheme',
  'tasks',
  'appIcon',
  'tabs',
  'accent',
  'bodyFont',
  'captureToken',
  'clock',
  'counters',
  'dailyTemplate',
  'dateFormat',
  'dayEnd',
  'dayStart',
  'daybreak',
  'dotStyle',
  'features',
  'finishStyle',
  'headerFont',
  'introMode',
  'listIcons',
  'name',
  'noteTipsDismissed',
  'onboardingSeen',
  'peopleFields',
  'recapLook',
  'shortcuts',
  'theme',
  'themePreset',
  'timelineMotion',
  'timelineStyle',
  'todayModules',
  'vaultDirty',
  'vaultLastError',
  'vaultLastSync',
  'weatherLocation',
  'weatherUnit',
  'windUnit',
];

misc.get('/settings', requireAuth, (c) =>
  withSettings(SETTINGS_READ, async () => {
    // One round trip's worth of waiting instead of a dozen in a row.
    const [accent, theme, headerFont, bodyFont, introMode, timelineStyle, timelineMotion, dayStart, dayEnd, listIcons, daily, weatherUnit, windUnit, weatherLocation, todayModules, captureToken, vault, onboardingSeen, themePreset, dotStyle, finishStyle, recapLook, peopleFields, clock, counters, daybreak, dateFormat, noteTipsDismissed] =
      await Promise.all([
        getSetting('accent', '#1F6F68'),
        getSetting('theme', 'system'),
        getSetting('headerFont', 'quicksand'),
        getSetting('bodyFont', 'inter'),
        getSetting<'daily' | 'always' | 'off'>('introMode', 'daily'),
        getSetting('timelineStyle', 'comet'),
        getSetting<'on' | 'off'>('timelineMotion', 'on'),
        getSetting('dayStart', DAY_START),
        getSetting('dayEnd', DAY_END),
        getSetting<Record<string, string>>('listIcons', {}),
        dailyTemplate(),
        getSetting<'F' | 'C'>('weatherUnit', 'F'),
        getSetting<'mph' | 'kmh'>('windUnit', 'mph'),
        getSetting<{ name: string; lat: number; lon: number } | null>('weatherLocation', null),
        getSetting<{ id: string; on: boolean; size?: string }[]>(
          'todayModules',
          TODAY_CORE.map((id) => (id === 'weather' ? { id, on: true, size: '1x' } : { id, on: true })),
        ),
        getCaptureToken(),
        vaultStatus(),
        getSetting('onboardingSeen', false),
        getSetting('themePreset', 'paper'),
        getSetting('dotStyle', 'classic'),
        getSetting('finishStyle', 'pop'),
        getSetting('recapLook', 'classic'),
        // Which optional details show for people in each area; an area not listed uses the defaults.
        getSetting<Record<string, string[]>>('peopleFields', {}),
        getSetting<'12' | '24'>('clock', '12'),
        getSetting<Record<string, { label: string; date: string }>>('counters', {}),
        getSetting<{ date: string; state: string; picks: string[] } | null>('daybreak', null),
        getSetting<string>('dateFormat', 'short'),
        getSetting('noteTipsDismissed', false),
      ]);
    const [features, shortcuts] = await Promise.all([
      getSetting<Record<string, boolean>>('features', {}),
      getSetting<string[]>('shortcuts', ['search', 'newnote', 'groceries', 'breather']),
    ]);
    return c.json({
      accent,
      theme,
      headerFont,
      bodyFont,
      introMode,
      timelineStyle,
      timelineMotion,
      dayStart,
      dayEnd,
      listIcons,
      dailyTemplate: daily,
      weatherUnit,
      windUnit,
      weatherLocation,
      todayModules,
      captureToken,
      vault,
      onboardingSeen,
      themePreset,
      dotStyle,
      finishStyle,
      recapLook,
      peopleFields,
      features,
      shortcuts,
      // Stored values can come back as numbers; the app expects '12' or '24'.
      clock: String(clock) === '24' ? '24' : '12',
      dateFormat: ['us', 'eu', 'iso'].includes(String(dateFormat)) ? String(dateFormat) : 'short',
      noteTipsDismissed: !!noteTipsDismissed,
      customTheme: await getSetting('customTheme', null),
      appIcon: await getSetting('appIcon', 'classic'),
      tabs: await getSetting('tabs', null),
      taskOptions: taskOptions(await getSetting('tasks', null)),
      counters,
      daybreak,
      // Your time zone: the one you picked, or the app's default.
      tz: appTz(),
      // Your first name, if you've shared it, and whether this is the app owner's account.
      name: await getSetting<string | null>('name', null),
      isOwner: currentTenant()?.userId === (await owner()).userId,
      // The day the account began (in its own time zone), for first-day gentleness like holding Daybreak back.
      since: await accountSince(),
    });
  }),
);

misc.patch('/settings', requireAuth, async (c) => {
  const input = z
    .object({
      accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      theme: z.enum(['system', 'light', 'dark']).optional(),
      headerFont: z.enum(HEADER_FONTS).optional(),
      bodyFont: z.enum(BODY_FONTS).optional(),
      introMode: z.enum(['daily', 'always', 'off']).optional(),
      // The day line's look as today's plan gets done ('none' for a plain line). Ids are checked in the app,
      // so a new style doesn't need a server change.
      timelineStyle: z.string().regex(/^[a-z]{2,24}$/).optional(),
      timelineMotion: z.enum(['on', 'off']).optional(),
      dayStart: halfHour.optional(),
      dayEnd: halfHour.optional(),
      listIcons: z.record(z.string().uuid(), z.string().regex(/^[a-zA-Z]{1,30}$/)).optional(),
      dailyTemplate: z.string().max(5000).optional(),
      weatherUnit: z.enum(['F', 'C']).optional(),
      windUnit: z.enum(['mph', 'kmh']).optional(),
      clock: z.enum(['12', '24']).optional(),
      dateFormat: z.enum(['short', 'us', 'eu', 'iso']).optional(),
      // Your time zone, by name (America/Chicago). Decides when your day turns over, reminders, and recaps.
      tz: z.string().refine(isTimeZone, 'That time zone isn’t one we know.').optional(),
      // What to call you.
      name: z.string().trim().max(40).optional(),
      // Daybreak: the day it last ran, how it ended, and up to three picked tasks for that day.
      daybreak: z
        .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), state: z.enum(['done', 'skipped']), picks: z.array(z.string().uuid()).max(3) })
        .optional(),
      // The countdown and count-up tiles: a short name and a date for each.
      counters: z
        .object({
          countdown: z.object({ label: z.string().trim().max(60), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).optional(),
          countup: z.object({ label: z.string().trim().max(60), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional(),
        })
        .optional(),
      weatherLocation: z
        .object({ name: z.string().trim().min(1).max(120), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
        .nullable()
        .optional(),
      todayModules: z
        .array(
          z.object({
            id: z.enum(TODAY_MODULES),
            on: z.boolean(),
            size: z.enum(['1x', '2x', '4x']).optional(),
            // Half or full width on Today's two-column grid.
            w: z.enum(['half', 'full']).optional(),
          }),
        )
        .max(TODAY_MODULES.length)
        .refine((a) => new Set(a.map((m) => m.id)).size === a.length, 'Each module once')
        .optional(),
      // The intro tour has been seen (or skipped) on this account, so it doesn't open on its own again.
      onboardingSeen: z.boolean().optional(),
      // The tips under an empty daily note were put away with "Got it."
      noteTipsDismissed: z.boolean().optional(),
      // Looks: a theme preset, the now-dot's shape, the check-off moment, and the recap's dress.
      themePreset: z.enum(PRESET_IDS).optional(),
      dotStyle: z
        .enum(['classic', 'star', 'sun', 'heart', 'plane', 'walk', 'jog', 'parkour', 'wheelchair', 'skate', 'swim', 'surf', 'dog', 'together', 'hover', 'moto', 'stroller', 'astro', 'rain'])
        .optional(),
      finishStyle: z.enum(FINISH_IDS).optional(),
      // The theme maker: a page, card, and text color for light and for dark.
      customTheme: z
        .object({
          light: z.object({ bg: HEX, surface: HEX, text: HEX }),
          dark: z.object({ bg: HEX, surface: HEX, text: HEX }),
        })
        .optional(),
      // The Home Screen icon, and the three tabs after Today.
      appIcon: z.enum(APP_ICON_IDS).optional(),
      tabs: z.array(z.enum(TAB_IDS)).max(3).optional(),
      // How tasks behave (Settings › Organize › Tasks). Saved whole.
      tasks: z
        .object({
          subtasks: z.boolean(),
          priority: z.boolean(),
          repeat: z.boolean(),
          statuses: z.boolean(),
          statusList: z
            .array(
              z.object({
                id: z.string().regex(/^[a-z0-9-]{1,40}$/),
                label: z.string().trim().min(1, 'Give each status a name').max(STATUS_LABEL_MAX, `Keep status names to ${STATUS_LABEL_MAX} characters`),
                color: HEX,
                done: z.boolean(),
              }),
            )
            .min(1)
            .max(STATUS_MAX, `Up to ${STATUS_MAX} statuses`)
            .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'Each status once')
            .refine((l) => l.some((x) => x.done) && l.some((x) => !x.done), 'Keep at least one done status and one that isn’t'),
          newTaskDate: z.enum(['none', 'today']),
          fullDay: z.number().int().min(0).max(30).optional(),
        })
        .optional(),
      recapLook: z.enum(['classic', 'polaroid', 'neon']).optional(),
      peopleFields: z.record(z.string().max(60), z.array(z.enum(PERSON_FIELDS)).max(PERSON_FIELDS.length)).optional(),
      // Which optional features are on (a feature not listed is on).
      features: z.partialRecord(z.enum(FEATURE_IDS), z.boolean()).optional(),
      // What the Shortcuts tile on Today holds, in order.
      shortcuts: z.array(z.enum(SHORTCUT_IDS)).max(8).optional(),
    })
    .parse(await c.req.json());
  // The day line needs a real span: the day has to end at least 4 hours after it starts.
  if (input.dayStart || input.dayEnd) {
    const start = minutesOf(input.dayStart ?? (await getSetting('dayStart', DAY_START)));
    const end = minutesOf(input.dayEnd ?? (await getSetting('dayEnd', DAY_END)));
    if (end - start < 240) throw new HTTPException(400, { message: 'Your day needs to end at least 4 hours after it starts.' });
  }
  for (const [k, v] of Object.entries(input)) await setSetting(k, v);
  return c.json({ ok: true });
});

/* ---------- Collapsed outline branches, per note, so they stay collapsed on every device ---------- */

const foldKey = z.string().regex(/^[a-z]+:[A-Za-z0-9-]{1,64}$/);

misc.get('/folds/:key', requireAuth, async (c) => {
  const key = foldKey.parse(c.req.param('key'));
  return c.json({ paths: await getSetting<string[]>(`fold:${key}`, []) });
});

misc.put('/folds/:key', requireAuth, async (c) => {
  const key = foldKey.parse(c.req.param('key'));
  const { paths } = z.object({ paths: z.array(z.string().max(4000)).max(500) }).parse(await c.req.json());
  await setSetting(`fold:${key}`, paths.length ? paths : null);
  return c.json({ ok: true });
});

misc.post('/settings/capture-token/rotate', requireAuth, async (c) => {
  await setSetting('captureToken', null);
  return c.json({ captureToken: await getCaptureToken() });
});

misc.post('/vault/sync', requireAuth, async (c) => {
  if (currentTenant()?.userId !== (await owner()).userId) return c.json({ error: 'The GitHub copy isn’t available on your account yet.' }, 403);
  const result = await syncVault({ force: true });
  return c.json(result, result.ok ? 200 : 500);
});
