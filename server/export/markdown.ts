import { asc } from 'drizzle-orm';
import { db } from '../db/client.js';
import {
  type EventRow,
  areas as areasTable,
  days as daysTable,
  eventPeople,
  events,
  habitLogs,
  habits,
  listItems,
  lists,
  meetingPeople,
  notes,
  people,
  tasks,
} from '../db/schema.js';
import { appTz, addDays } from '../lib/dates.js';
import { startDates } from '../lib/events.js';

/**
 * Everything as Obsidian-friendly markdown, one Map of path to file. The same files go into the readable copy
 * on Export (a .zip) and into the GitHub backup, so both stay in step. Plain text throughout: it opens in any
 * editor, and in Obsidian the [[links]] tie tasks, notes, people, and events together.
 *
 * Nothing secret goes in: no settings at all, so no calendar links, capture key, or sign-in details.
 */

/** The folders a vault is made of, plus README.md at the top. Sync manages exactly these. */
export const VAULT_FOLDERS = ['Tasks/', 'Events/', 'Daily/', 'Notes/', 'Meetings/', 'People/', 'Lists/', 'Habits/'] as const;

const FOLDER_NOTES: Record<(typeof VAULT_FOLDERS)[number], string> = {
  'Tasks/': 'one list per area, with due dates, times, sub-tasks, and what’s done. A task with notes, sub-tasks, or links gets its own page in its area’s folder.',
  'Events/': 'your own calendar events, one page each, with when, where, who, and their notes.',
  'Daily/': 'your daily notes, with that day’s schedule, what got done, and what went well.',
  'Notes/': 'your notes, one page each.',
  'Meetings/': 'notes from meetings on your connected calendars.',
  'People/': 'one page per person, with their details, events together, and meetings.',
  'Lists/': 'your hobby lists and groceries.',
  'Habits/': 'what you track, plus a table for each month.',
};

type Task = typeof tasks.$inferSelect;
type Note = typeof notes.$inferSelect;
type Person = typeof people.$inferSelect;

/* ---------- formatting ---------- */

/** A file name that works everywhere (Windows, iPhone, Obsidian links): no reserved characters, no leading dots. */
export function safeName(s: string) {
  let out = s
    .replace(/:\s+/g, ' - ')
    .replace(/[\\/:]/g, '-')
    // eslint-disable-next-line no-control-regex
    .replace(/[*?"<>|#^[\]\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  out = out.replace(/^[.\s-]+|[.\s]+$/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out)) out += '-';
  return out || 'Untitled';
}

/** The calendar day a moment fell on, in the app's time zone. */
const localDay = (d: Date | null) => (d ? new Intl.DateTimeFormat('en-CA', { timeZone: appTz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d)) : '');

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts });
const LONG = fmt({ weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
const PLAIN = fmt({ year: 'numeric', month: 'long', day: 'numeric' });
const NO_YEAR = fmt({ month: 'long', day: 'numeric' });

/** "Thursday, December 10, 2026" */
const longDate = (d: string) => LONG.format(new Date(`${d}T12:00:00Z`));

/** "June 20, 2015", or "June 20" for a date saved without a year (--06-20). */
function niceDate(d: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return PLAIN.format(new Date(`${d}T12:00:00Z`));
  const m = d.match(/^--(\d{2})-(\d{2})$/);
  return m ? NO_YEAR.format(new Date(`2000-${m[1]}-${m[2]}T12:00:00Z`)) : d;
}

/** "2:30 PM" from "14:30" (or "14:30:00"). */
function clock(t: string) {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const andList = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`);
const weekdaysOf = (rule: string) => rule.slice(7).split(',').map((d) => DAY_NAMES[Number(d)]);

/** A repeat rule in words: "Every Monday and Thursday", "Every 2 weeks". */
function repeatText(rule: string) {
  const simple: Record<string, string> = { daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };
  if (simple[rule]) return simple[rule];
  if (rule.startsWith('weekly:')) return `Every ${andList(weekdaysOf(rule))}`;
  const m = rule.match(/^every:(\d+):(days|weeks)$/);
  if (m) return m[1] === '1' ? `Every ${m[2].slice(0, -1)}` : `Every ${m[1]} ${m[2]}`;
  return rule;
}

/** The same rule the way the Obsidian Tasks plugin reads it. */
function tasksRule(rule: string) {
  const simple: Record<string, string> = { daily: 'every day', weekdays: 'every weekday', weekly: 'every week', monthly: 'every month', yearly: 'every year' };
  if (simple[rule]) return simple[rule];
  if (rule.startsWith('weekly:')) return `every week on ${weekdaysOf(rule).join(', ')}`;
  const m = rule.match(/^every:(\d+):(days|weeks)$/);
  if (m) return `every ${m[1]} ${m[2]}`;
  return rule;
}

/** Which weekdays a habit is on, from its bits (Sunday = 1 ... Saturday = 64). */
function habitDays(bits: number) {
  const b = bits || 127;
  if (b === 127) return 'Every day';
  if (b === 62) return 'Weekdays';
  if (b === 65) return 'Weekends';
  return DAY_NAMES.filter((_, i) => b & (1 << i))
    .map((d) => d.slice(0, 3))
    .join(', ');
}

/** YAML front matter (Obsidian shows it as Properties). Empty values are left out. */
function frontmatter(obj: Record<string, unknown>) {
  const lines = Object.entries(obj)
    .filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => (Array.isArray(v) ? `${k}:\n${v.map((x) => `  - ${JSON.stringify(x)}`).join('\n')}` : `${k}: ${JSON.stringify(v)}`));
  return lines.length ? `---\n${lines.join('\n')}\n---` : '';
}

/** A page from its blocks, one blank line apart; empty blocks drop out. */
const page = (...blocks: (string | null | undefined)[]) =>
  `${blocks
    .filter((b): b is string => !!b && !!b.trim())
    .map((b) => b.replace(/\s+$/, ''))
    .join('\n\n')}\n`;
const section = (title: string, lines: string[]) => (lines.length ? `## ${title}\n\n${lines.join('\n')}` : '');
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
/** Link text can't hold brackets. */
const alias = (s: string) => s.replace(/[[\]]/g, '');
const wiki = (stem: string, label?: string) => (label === undefined || label === stem ? `[[${stem}]]` : `[[${stem}|${alias(label)}]]`);

/** Tasks hold their open, waiting, and someday kinds as plain "open" now. */
const statusOf = (t: Task) => (t.status === 'done' || t.status === 'dropped' ? t.status : 'open');

/** One task as an Obsidian Tasks line: "- [ ] Call Sam ⏰ 2:30 PM ⏫ 🔁 every week 📅 2026-12-10". */
function taskLine(t: Task, name: string) {
  const status = statusOf(t);
  const box = status === 'done' ? '[x]' : status === 'dropped' ? '[-]' : '[ ]';
  // The time is part of the text: Tasks reads its own signs from the end of the line, so they go last.
  const bits = [name];
  if (t.dueTime && t.dueDate) bits.push(`⏰ ${clock(t.dueTime)}`);
  if (t.flagged) bits.push('⏫');
  if (t.recurrence) bits.push(`🔁 ${tasksRule(t.recurrence)}`);
  if (t.dueDate) bits.push(`📅 ${t.dueDate}`);
  if (status === 'done' && t.completedAt) bits.push(`✅ ${localDay(t.completedAt)}`);
  return `- ${box} ${bits.join(' ')}`;
}

/** An outline body nested one level under a line above it. */
const nest = (body: string) =>
  body
    .replace(/\s+$/, '')
    .split('\n')
    .map((l) => `\t${l}`)
    .join('\n');

/** "Thursday, December 10, 2026, 9:00 AM to 10:00 AM", "..., all day", or "... at 9:00 AM" for a moment. */
function whenText(e: EventRow) {
  const multi = !!e.endDate && e.endDate > e.date;
  if (!e.startTime) return multi ? `${longDate(e.date)} to ${longDate(e.endDate!)}, all day` : `${longDate(e.date)}, all day`;
  const start = clock(e.startTime);
  if (multi) return `${longDate(e.date)}, ${start} to ${longDate(e.endDate!)}${e.endTime ? `, ${clock(e.endTime)}` : ''}`;
  return e.endTime ? `${longDate(e.date)}, ${start} to ${clock(e.endTime)}` : `${longDate(e.date)} at ${start}`;
}

const MENTION_RE = /\[\[(task|note|person|event):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\|([^\]]*))?\]\]/gi;
const LINK_RE = /\[\[([^\]|#]+)((?:[|#][^\]]*)?)\]\]/g;

/* ---------- the vault ---------- */

export async function renderVault(opts: { madeAt?: Date } = {}): Promise<Map<string, string>> {
  const [areaRows, allTasks, allNotes, allPeople, attendees, allEvents, eventWho, allLists, allItems, habitRows, logs, closedDays] = await Promise.all([
    db.select().from(areasTable).orderBy(asc(areasTable.sort), asc(areasTable.name)),
    db.select().from(tasks).orderBy(asc(tasks.sort), asc(tasks.createdAt), asc(tasks.id)),
    db.select().from(notes).orderBy(asc(notes.date), asc(notes.startTime), asc(notes.createdAt), asc(notes.id)),
    db.select().from(people).orderBy(asc(people.name), asc(people.id)),
    db.select().from(meetingPeople),
    db.select().from(events).orderBy(asc(events.date), asc(events.startTime), asc(events.createdAt), asc(events.id)),
    db.select().from(eventPeople),
    db.select().from(lists).orderBy(asc(lists.section), asc(lists.sort), asc(lists.createdAt), asc(lists.id)),
    db.select().from(listItems).orderBy(asc(listItems.sort), asc(listItems.createdAt), asc(listItems.id)),
    db.select().from(habits).orderBy(asc(habits.sort), asc(habits.name)),
    db.select().from(habitLogs).orderBy(asc(habitLogs.date)),
    db.select().from(daysTable).orderBy(asc(daysTable.date)),
  ]);
  const files = new Map<string, string>();
  const areaName = new Map(areaRows.map((a) => [a.id, a.name]));
  const nameOfArea = (id: string | null) => (id ? (areaName.get(id) ?? id) : null);

  // Steps (sub-tasks) belong to their task; a task's notes are the notes attached to it.
  const top = allTasks.filter((t) => !t.parentId);
  const parentOf = new Map(allTasks.filter((t) => t.parentId).map((t) => [t.id, t.parentId!]));
  const stepsOf = new Map<string, Task[]>();
  for (const t of allTasks) if (t.parentId) stepsOf.set(t.parentId, [...(stepsOf.get(t.parentId) ?? []), t]);
  const notesOf = new Map<string, Note[]>();
  for (const n of allNotes) if (n.taskId) notesOf.set(n.taskId, [...(notesOf.get(n.taskId) ?? []), n]);
  const dailyNotes = allNotes.filter((n) => n.kind === 'daily' && n.date);
  const meetings = allNotes.filter((n) => n.kind === 'meeting');
  const plainNotes = allNotes.filter((n) => n.kind !== 'daily' && n.kind !== 'meeting');

  /* What each body mentions, by id: [[task:<id>|Label]] mentions, and plain [[Title]] links the way the app reads them. */
  const byText = new Map<string, string>();
  const learn = (text: string | null | undefined, id: string) => {
    const k = text?.trim().toLowerCase();
    if (k && !byText.has(k)) byText.set(k, id);
  };
  for (const t of top) learn(t.title, t.id);
  for (const p of allPeople) learn(p.name, p.id);
  for (const n of allNotes) learn(n.kind === 'daily' ? n.date : n.title, n.id);
  // A step is mentioned through its task's page.
  const owner = (id: string) => parentOf.get(id) ?? id;
  const mentions = (body: string) => {
    const out = new Set<string>();
    for (const m of body.matchAll(MENTION_RE)) out.add(owner(m[2].toLowerCase()));
    for (const m of body.matchAll(LINK_RE)) {
      const id = byText.get(m[1].trim().toLowerCase());
      if (id) out.add(owner(id));
    }
    return out;
  };
  const mentionedBy = new Map<string, Set<string>>();
  const sources: { id: string; body: string }[] = [
    ...allNotes.map((n) => ({ id: n.id, body: n.body })),
    ...allEvents.map((e) => ({ id: e.id, body: e.body })),
    ...allPeople.map((p) => ({ id: p.id, body: p.body })),
    ...allTasks.map((t) => ({ id: owner(t.id), body: t.body })),
  ];
  for (const s of sources) {
    for (const target of mentions(s.body)) {
      if (target === s.id) continue;
      mentionedBy.set(target, (mentionedBy.get(target) ?? new Set()).add(s.id));
    }
  }

  // A task gets its own page when there's more to it than one line: notes, steps, attached notes, or links to it.
  const ownPage = (t: Task) => !!t.body.trim() || stepsOf.has(t.id) || notesOf.has(t.id) || mentionedBy.has(t.id);

  /* File names (stems) are unique across the whole vault, ignoring case, so every [[link]] has one place to go. */
  const taken = new Set<string>();
  const stem = new Map<string, string>();
  const claim = (key: string, wanted: string) => {
    let s = safeName(wanted);
    if (taken.has(s.toLowerCase())) s = safeName(`${s.slice(0, 92)} ${key.replace(/-/g, '').slice(0, 6)}`);
    for (let i = 2; taken.has(s.toLowerCase()); i++) s = safeName(`${wanted.slice(0, 90)} ${i}`);
    taken.add(s.toLowerCase());
    stem.set(key, s);
    return s;
  };
  claim('readme', 'README');
  const groups: { key: string; name: string; tasks: Task[] }[] = [
    { key: 'area:', name: 'Inbox', tasks: top.filter((t) => !t.area || !areaName.has(t.area)) },
    ...areaRows.map((a) => ({ key: `area:${a.id}`, name: a.name, tasks: top.filter((t) => t.area === a.id) })),
  ].filter((g) => g.tasks.length);
  for (const g of groups) claim(g.key, g.name);
  const shownLists = allLists.filter((l) => l.section !== 'gifts');
  for (const l of shownLists) claim(l.id, l.name);
  const months = [...new Set(logs.map((l) => l.date.slice(0, 7)))].sort();
  if (habitRows.length) claim('habits', 'Habits');
  for (const m of months) claim(`habits:${m}`, m);
  for (const p of allPeople) claim(p.id, p.name);
  for (const e of allEvents) claim(e.id, `${e.date} ${e.title}`);
  const wentWell = new Map(closedDays.filter((d) => d.wentWell.trim()).map((d) => [d.date, d.wentWell.trim()]));
  const dailyByDate = new Map(dailyNotes.map((n) => [n.date!, n]));
  const dailyDates = [...new Set([...dailyByDate.keys(), ...wentWell.keys()])].sort();
  for (const d of dailyDates) claim(dailyByDate.get(d)?.id ?? `day:${d}`, d);
  for (const n of meetings) claim(n.id, `${n.date ?? ''} ${n.title || 'Meeting'}`);
  for (const n of [...plainNotes].sort((a, b) => +a.createdAt - +b.createdAt || a.id.localeCompare(b.id))) claim(n.id, n.title || 'Untitled');
  const pagedTasks = top.filter(ownPage).sort((a, b) => +a.createdAt - +b.createdAt || a.id.localeCompare(b.id));
  for (const t of pagedTasks) claim(t.id, t.title);

  const stemOf = (id: string | null) => (id ? (stem.get(id) ?? stem.get(owner(id)) ?? null) : null);
  const link = (id: string | null, label?: string) => {
    const s = stemOf(id);
    return s ? wiki(s, label) : null;
  };
  /** Mentions become links to the right page; plain [[Title]] links are pointed at the file that title now lives in. */
  const fixLinks = (body: string) =>
    body
      .replace(MENTION_RE, (_m, _type: string, id: string, label: string | undefined) => {
        const s = stemOf(id.toLowerCase());
        return s ? wiki(s, label ?? s) : (label ?? '');
      })
      .replace(LINK_RE, (m, text: string, rest: string) => {
        const t = text.trim();
        if (taken.has(t.toLowerCase())) return m;
        const s = stemOf(byText.get(t.toLowerCase()) ?? null);
        if (!s) return m;
        return rest ? `[[${s}${rest}]]` : wiki(s, t);
      });
  const body = (text: string) => fixLinks(text).replace(/\s+$/, '');
  /** Pages that mention this one (Obsidian shows these as backlinks; this keeps them in plain text too). */
  const mentionedIn = (id: string, skip: string[] = []) =>
    section(
      'Mentioned in',
      [...(mentionedBy.get(id) ?? [])]
        .filter((s) => !skip.includes(s))
        .map((s) => stemOf(s))
        .filter((s): s is string => !!s)
        .sort((a, b) => a.localeCompare(b))
        .map((s) => `- [[${s}]]`),
    );
  const taskLabel = (t: Task) => link(t.id, t.title) ?? t.title;

  /* ---------- Tasks ---------- */

  const byDue = (a: Task, b: Task) =>
    (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') || a.sort - b.sort || +a.createdAt - +b.createdAt;
  const byRecent = (a: Task, b: Task) => +(b.completedAt ?? b.updatedAt) - +(a.completedAt ?? a.updatedAt) || a.id.localeCompare(b.id);
  const withSteps = (t: Task) => [taskLine(t, taskLabel(t)), ...(stepsOf.get(t.id) ?? []).map((s) => `\t${taskLine(s, s.title)}`)].join('\n');

  for (const g of groups) {
    const folder = stem.get(g.key)!;
    const open = g.tasks.filter((t) => statusOf(t) === 'open').sort(byDue);
    const done = g.tasks.filter((t) => statusOf(t) === 'done').sort(byRecent);
    const dropped = g.tasks.filter((t) => statusOf(t) === 'dropped').sort(byRecent);
    files.set(`Tasks/${folder}.md`, page(`# ${g.name}`, open.map(withSteps).join('\n') || '_Nothing open_', section('Done', done.map(withSteps)), section('Dropped', dropped.map(withSteps))));

    for (const t of g.tasks.filter(ownPage)) {
      const fm = frontmatter({
        area: nameOfArea(t.area),
        status: statusOf(t),
        due: t.dueDate,
        time: t.dueDate ? t.dueTime : null,
        flagged: t.flagged,
        repeat: t.recurrence ? repeatText(t.recurrence) : null,
        created: localDay(t.createdAt),
        completed: statusOf(t) === 'done' ? localDay(t.completedAt) : null,
      });
      const steps = (stepsOf.get(t.id) ?? []).map((s) => [taskLine(s, s.title), s.body.trim() ? nest(fixLinks(s.body)) : ''].filter(Boolean).join('\n'));
      const attached = notesOf.get(t.id) ?? [];
      files.set(
        `Tasks/${folder}/${stem.get(t.id)}.md`,
        page(
          fm,
          `# ${t.title}`,
          body(t.body),
          section('Sub-tasks', steps),
          section('Notes', attached.map((n) => `- ${link(n.id)}`)),
          mentionedIn(
            t.id,
            attached.map((n) => n.id),
          ),
        ),
      );
    }
  }

  /* ---------- Events ---------- */

  const whoAt = (eventId: string) =>
    eventWho
      .filter((w) => w.eventId === eventId)
      .map((w) => stemOf(w.personId))
      .filter((s): s is string => !!s)
      .sort((a, b) => a.localeCompare(b));
  for (const e of allEvents) {
    const who = whoAt(e.id);
    const fm = frontmatter({
      date: e.date,
      end_date: e.endDate && e.endDate > e.date ? e.endDate : null,
      start: e.startTime,
      end: e.startTime ? e.endTime : null,
      all_day: !e.startTime,
      location: e.location,
      area: nameOfArea(e.area),
      repeat: e.recurrence ? repeatText(e.recurrence) : null,
      until: e.recurrence ? e.until : null,
      people: who.map((s) => `[[${s}]]`),
    });
    const details = [`- **When:** ${whenText(e)}`];
    if (e.recurrence) details.push(`- **Repeats:** ${repeatText(e.recurrence)}${e.until ? `, until ${longDate(e.until)}` : ''}`);
    if (e.location) details.push(`- **Where:** ${e.location}`);
    if (who.length) details.push(`- **With:** ${who.map((s) => `[[${s}]]`).join(', ')}`);
    const notesPart = body(e.body);
    files.set(`Events/${stem.get(e.id)}.md`, page(fm, `# ${e.title}`, details.join('\n'), notesPart && `## Notes\n\n${notesPart}`, mentionedIn(e.id)));
  }

  /* ---------- Daily ---------- */

  // Each day's schedule: your events (repeats and multi-day ones included) and meetings.
  const schedule = new Map<string, { sortKey: string; line: string }[]>();
  const addTo = (d: string, sortKey: string, line: string) => schedule.set(d, [...(schedule.get(d) ?? []), { sortKey, line }]);
  if (dailyDates.length) {
    const want = new Set(dailyDates);
    const [first, last] = [dailyDates[0], dailyDates[dailyDates.length - 1]];
    for (const e of allEvents) {
      const span = e.endDate && e.endDate > e.date ? Math.round((Date.parse(e.endDate) - Date.parse(e.date)) / 86_400_000) : 0;
      for (const s of startDates(e, first, last)) {
        for (let k = 0; k <= span; k++) {
          const d = addDays(s, k);
          if (!want.has(d)) continue;
          const when = !e.startTime ? 'All day' : k === 0 ? clock(e.startTime) : 'Continues';
          addTo(d, !e.startTime ? '0' : k === 0 ? `1${e.startTime}` : '0', `- ${when}: ${link(e.id, e.title)}`);
        }
      }
    }
    for (const m of meetings) {
      if (!m.date || !want.has(m.date)) continue;
      addTo(m.date, m.startTime ? `1${m.startTime.slice(0, 5)}` : '0', `- ${m.startTime ? clock(m.startTime) : 'All day'}: ${link(m.id, m.title || 'Meeting')}`);
    }
  }
  const finishedOn = new Map<string, Task[]>();
  for (const t of allTasks) {
    if (statusOf(t) !== 'done' || !t.completedAt) continue;
    const d = localDay(t.completedAt);
    finishedOn.set(d, [...(finishedOn.get(d) ?? []), t]);
  }
  for (const d of dailyDates) {
    const n = dailyByDate.get(d);
    const key = n?.id ?? `day:${d}`;
    const plan = (schedule.get(d) ?? []).sort((a, b) => a.sortKey.localeCompare(b.sortKey)).map((x) => x.line);
    // A step says which task it's part of.
    const done = (finishedOn.get(d) ?? []).map((t) => {
      const parent = t.parentId ? allTasks.find((x) => x.id === t.parentId) : null;
      return taskLine(t, parent ? `${t.title} (${taskLabel(parent)})` : taskLabel(t));
    });
    const well = wentWell.get(d);
    files.set(
      `Daily/${stem.get(key)}.md`,
      page(frontmatter({ date: d }), `# ${longDate(d)}`, n && body(n.body), section('Schedule', plan), section('Done', done), well && section('What went well', [well]), n && mentionedIn(n.id)),
    );
  }

  /* ---------- Meetings and notes ---------- */

  for (const n of meetings) {
    const who = attendees
      .filter((a) => a.noteId === n.id)
      .map((a) => stemOf(a.personId))
      .filter((s): s is string => !!s)
      .sort((a, b) => a.localeCompare(b))
      .map((s) => `[[${s}]]`);
    const fm = frontmatter({ date: n.date, start: n.startTime?.slice(0, 5), end: n.endTime?.slice(0, 5), area: nameOfArea(n.area), task: link(n.taskId), people: who });
    files.set(`Meetings/${stem.get(n.id)}.md`, page(fm, `# ${n.title || 'Meeting'}`, body(n.body), mentionedIn(n.id)));
  }
  for (const n of plainNotes) {
    const fm = frontmatter({ area: nameOfArea(n.area), task: link(n.taskId), created: localDay(n.createdAt), updated: localDay(n.updatedAt) });
    files.set(`Notes/${stem.get(n.id)}.md`, page(fm, `# ${n.title || 'Untitled'}`, body(n.body), mentionedIn(n.id)));
  }

  /* ---------- People ---------- */

  for (const p of allPeople) files.set(`People/${stem.get(p.id)}.md`, personPage(p));
  function personPage(p: Person) {
    const f = p.fields ?? {};
    const fm = frontmatter({
      first_name: p.firstName,
      last_name: p.lastName,
      area: nameOfArea(p.area),
      title: p.title,
      organization: p.company,
      birthday: p.birthday,
      email: f.email,
      phone: f.phone,
      address: f.address,
      nickname: f.nickname,
      pronouns: f.pronouns,
      how_met: f.howMet,
      website: f.website,
      partner: f.partner,
      kids: f.kids,
      keep_in_touch: p.keepInTouchWeeks ? (p.keepInTouchWeeks === 1 ? 'Every week' : `Every ${p.keepInTouchWeeks} weeks`) : null,
      last_caught_up: p.lastCaughtUp,
    });
    const dates = [...(p.birthday ? [{ label: 'Birthday', date: p.birthday }] : []), ...(f.dates ?? [])].map((d) => `- ${d.label}: ${niceDate(d.date)}`);
    const together = eventWho
      .filter((w) => w.personId === p.id)
      .map((w) => stemOf(w.eventId))
      .filter((s): s is string => !!s)
      .sort((a, b) => a.localeCompare(b))
      .map((s) => `- [[${s}]]`);
    const met = attendees
      .filter((a) => a.personId === p.id)
      .map((a) => stemOf(a.noteId))
      .filter((s): s is string => !!s)
      .sort((a, b) => a.localeCompare(b))
      .map((s) => `- [[${s}]]`);
    const notesPart = body(p.body);
    return page(fm, `# ${p.name}`, section('Important dates', dates), notesPart && `## Notes\n\n${notesPart}`, section('Events', together), section('Meetings', met), mentionedIn(p.id));
  }

  /* ---------- Lists ---------- */

  for (const l of shownLists) {
    const its = allItems.filter((i) => i.listId === l.id);
    const open = its.filter((i) => !i.done).map((i) => `- [ ] ${i.title}`);
    const done = its
      .filter((i) => i.done)
      .sort((a, b) => +(b.doneAt ?? b.createdAt) - +(a.doneAt ?? a.createdAt) || a.id.localeCompare(b.id))
      .map((i) => `- [x] ${i.title}${i.doneAt ? ` ✅ ${localDay(i.doneAt)}` : ''}`);
    files.set(`Lists/${stem.get(l.id)}.md`, page(frontmatter({ section: l.section }), `# ${l.name}`, open.join('\n') || '_Nothing here yet_', section('Done', done)));
  }

  /* ---------- Habits ---------- */

  if (habitRows.length) {
    type Habit = (typeof habitRows)[number];
    const goal = (h: Habit) => (h.kind === 'count' ? `${h.target} ${h.unit.trim() || (h.target === 1 ? 'time' : 'times')} a day` : 'Once a day');
    const cols: [string, (h: Habit) => string][] = [
      ['Habit', (h) => `${h.name}${h.archived ? ' (archived)' : ''}`],
      ['Goal', goal],
      ['Days', (h) => habitDays(h.days)],
    ];
    if (habitRows.some((h) => h.area)) cols.push(['Area', (h) => nameOfArea(h.area) ?? '']);
    if (habitRows.some((h) => h.note.trim())) cols.push(['Note', (h) => h.note.trim()]);
    const head = `| ${cols.map(([c]) => c).join(' | ')} |\n|${cols.map(() => '---').join('|')}|`;
    const row = (h: Habit) => `| ${cols.map(([, f]) => cell(f(h))).join(' | ')} |`;
    const monthLinks = [...months].reverse().map((m) => `- [[${stem.get(`habits:${m}`)}]]`);
    files.set('Habits/Habits.md', page('# Habits', `${head}\n${habitRows.map(row).join('\n')}`, section('By month', monthLinks)));
  }
  for (const m of months) {
    const inMonth = logs.filter((l) => l.date.startsWith(m));
    const shown = habitRows.filter((h) => inMonth.some((l) => l.habitId === h.id));
    const dates = [...new Set(inMonth.map((l) => l.date))].sort();
    const value = (h: (typeof habitRows)[number], d: string) => {
      const v = inMonth.find((l) => l.habitId === h.id && l.date === d)?.value ?? 0;
      if (!v) return '';
      if (h.kind !== 'count') return '✓';
      return v >= h.target ? `${v}/${h.target} ✓` : `${v}/${h.target}`;
    };
    const head = `| Date | ${shown.map((h) => cell(h.name)).join(' | ')} |\n|---|${shown.map(() => '---').join('|')}|`;
    const rows = dates.map((d) => `| ${d} | ${shown.map((h) => value(h, d)).join(' | ')} |`).join('\n');
    const title = fmt({ year: 'numeric', month: 'long' }).format(new Date(`${m}-15T12:00:00Z`));
    files.set(`Habits/${stem.get(`habits:${m}`)}.md`, page(`# Habits, ${title}`, `${head}\n${rows}`));
  }

  /* ---------- README ---------- */

  const present = VAULT_FOLDERS.filter((f) => [...files.keys()].some((p) => p.startsWith(f)));
  const made = opts.madeAt ? `made on ${longDate(localDay(opts.madeAt))}` : 'kept up to date automatically';
  files.set(
    'README.md',
    `# Doin’ My Best

A readable copy of everything in Doin’ My Best, ${made}.

Every file is plain Markdown, so it opens in any text editor. For links between everything, open this folder as a vault in Obsidian.

## What’s inside

${present.map((f) => `- **${f.slice(0, -1)}**: ${FOLDER_NOTES[f]}`).join('\n')}

## Good to know

- Task lines follow the Obsidian Tasks format: 📅 due date, ⏰ time, ⏫ flagged, 🔁 repeats, and ✅ the day it got done.
- Names in double brackets are links between tasks, notes, people, and events.
- Calendar links, passwords, and sign-in details are never included.
- For one file with absolutely everything, ready for another app, download the Full backup from Export.
`,
  );

  return files;
}
