import { and, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { events, links, notes, people, tasks } from '../db/schema.js';

export function extractWikilinks(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) out.add(m[1].trim());
  return [...out].filter(Boolean);
}

export type LinkTarget = { type: 'task' | 'person' | 'note' | 'event'; id: string; label: string };

/** Mentions point at an object by type and id: [[task:<uuid>|Label]]. Renames never break them. */
export const MENTION = /^(task|note|person|event):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Resolve "[[task:<id>]]" (a mention), "[[A260001]]", "[[A260001 Q1 planning]]", "[[Q1 planning]]",
 * "[[Person name]]" or "[[Note title]]".
 */
export async function resolveLink(db: DB, text: string): Promise<LinkTarget | null> {
  const mention = MENTION.exec(text);
  if (mention) {
    const [type, id] = [mention[1].toLowerCase() as LinkTarget['type'], mention[2].toLowerCase()];
    if (type === 'task') {
      const [t] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
      return t ? { type, id, label: t.number ? `${t.number} ${t.title}` : t.title } : null;
    }
    if (type === 'person') {
      const [p] = await db.select().from(people).where(eq(people.id, id)).limit(1);
      return p ? { type, id, label: p.name } : null;
    }
    if (type === 'event') {
      const [e] = await db.select().from(events).where(eq(events.id, id)).limit(1);
      return e ? { type, id, label: e.title } : null;
    }
    const [n] = await db.select().from(notes).where(eq(notes.id, id)).limit(1);
    return n ? { type, id, label: n.title || n.date || 'Note' } : null;
  }
  const num = text.match(/^(A\d{6})\b/i);
  if (num) {
    const [t] = await db.select().from(tasks).where(eq(tasks.number, num[1].toUpperCase())).limit(1);
    if (t) return { type: 'task', id: t.id, label: `${t.number} ${t.title}` };
  }
  const [t] = await db.select().from(tasks).where(and(ilike(tasks.title, text), isNull(tasks.parentId))).limit(1);
  if (t) return { type: 'task', id: t.id, label: t.number ? `${t.number} ${t.title}` : t.title };
  const [person] = await db.select().from(people).where(ilike(people.name, text)).limit(1);
  if (person) return { type: 'person', id: person.id, label: person.name };
  const [n] = await db
    .select()
    .from(notes)
    .where(or(ilike(notes.title, text), sql`${notes.kind} = 'daily' and ${notes.date}::text = ${text}`))
    .limit(1);
  if (n) return { type: 'note', id: n.id, label: n.title || n.date || 'Note' };
  return null;
}

export async function saveLinks(db: DB, fromId: string, body: string) {
  await db.delete(links).where(eq(links.fromId, fromId));
  const seen = new Set<string>();
  for (const text of extractWikilinks(body)) {
    const t = await resolveLink(db, text);
    if (!t || t.id === fromId || seen.has(t.id)) continue;
    seen.add(t.id);
    await db.insert(links).values({ fromId, toType: t.type, toId: t.id }).onConflictDoNothing();
  }
}

/** After a rename, mentions of the object everywhere show its new name. */
export async function relabelMentions(db: DB, type: LinkTarget['type'], id: string, label: string) {
  const pattern = `\\[\\[${type}:${id}\\|[^\\]]*\\]\\]`;
  const replacement = `[[${type}:${id}|${label.replace(/[\]\\]/g, '').replace(/\$/g, '$$$$')}]]`;
  const like = `%${type}:${id}%`;
  for (const table of [notes, tasks, people, events]) {
    await db
      .update(table)
      .set({ body: sql`regexp_replace(${table.body}, ${pattern}, ${replacement}, 'g')` })
      .where(sql`${table.body} like ${like}`);
  }
}
