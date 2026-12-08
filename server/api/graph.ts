import { Hono } from 'hono';
import { db } from '../db/client.js';
import { eventPeople, events, links, meetingPeople, notes, people, tasks } from '../db/schema.js';

export const graphApi = new Hono();

export type GraphNode = {
  id: string;
  type: 'note' | 'daily' | 'person' | 'task' | 'event';
  label: string;
  area: string | null;
  /** Tasks only: finished, drawn a little faded. */
  done?: boolean;
  /** Daily notes: the day, for opening it. */
  date?: string | null;
};
export type GraphLink = { source: string; target: string };
export type Graph = { nodes: GraphNode[]; links: GraphLink[] };

const dayLabel = (d: string | null) => {
  if (!d) return 'Daily note';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

/**
 * Everything that's connected, as one graph: @mentions in notes and events (the links table), the people at a meeting
 * or event, and the task a note belongs to. Only things with at least one connection are included, unless
 * `unlinked` asks for the lone notes too. Links are undirected and listed once.
 */
export async function buildGraph(opts: { unlinked?: boolean } = {}): Promise<Graph> {
  const [noteRows, taskRows, personRows, eventRows, linkRows, meetRows, evPeopleRows] = await Promise.all([
    db.select({ id: notes.id, kind: notes.kind, title: notes.title, date: notes.date, area: notes.area, taskId: notes.taskId }).from(notes),
    db.select({ id: tasks.id, title: tasks.title, area: tasks.area, status: tasks.status, parentId: tasks.parentId }).from(tasks),
    db.select({ id: people.id, name: people.name, area: people.area }).from(people),
    db.select({ id: events.id, title: events.title, area: events.area }).from(events),
    db.select().from(links),
    db.select().from(meetingPeople),
    db.select().from(eventPeople),
  ]);

  const all = new Map<string, GraphNode>();
  for (const n of noteRows) {
    const daily = n.kind === 'daily';
    all.set(n.id, { id: n.id, type: daily ? 'daily' : 'note', label: daily ? dayLabel(n.date) : n.title?.trim() || 'Untitled note', area: n.area, ...(daily ? { date: n.date } : {}) });
  }
  const taskArea = new Map(taskRows.map((t) => [t.id, t.area]));
  for (const t of taskRows) {
    // A step takes its area from its parent.
    const area = t.area ?? (t.parentId ? (taskArea.get(t.parentId) ?? null) : null);
    all.set(t.id, { id: t.id, type: 'task', label: t.title, area, done: t.status === 'done' });
  }
  for (const p of personRows) all.set(p.id, { id: p.id, type: 'person', label: p.name, area: p.area });
  for (const e of eventRows) all.set(e.id, { id: e.id, type: 'event', label: e.title, area: e.area });

  const seen = new Set<string>();
  const out: GraphLink[] = [];
  const connect = (a: string, b: string | null) => {
    if (!b || a === b || !all.has(a) || !all.has(b)) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ source: a, target: b });
  };
  for (const l of linkRows) connect(l.fromId, l.toId);
  for (const m of meetRows) connect(m.noteId, m.personId);
  for (const e of evPeopleRows) connect(e.eventId, e.personId);
  for (const n of noteRows) connect(n.id, n.taskId);

  const used = new Set<string>();
  for (const l of out) {
    used.add(l.source);
    used.add(l.target);
  }
  const nodes = [...all.values()].filter((n) => used.has(n.id) || (opts.unlinked && n.type === 'note'));
  return { nodes, links: out };
}

graphApi.get('/graph', async (c) => c.json(await buildGraph({ unlinked: c.req.query('unlinked') === '1' })));
