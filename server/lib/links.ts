import { and, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { links, notes, people, tasks } from '../db/schema.js';

export function extractWikilinks(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) out.add(m[1].trim());
  return [...out].filter(Boolean);
}

export type LinkTarget = { type: 'task' | 'person' | 'note'; id: string; label: string };

/** Resolve "[[A260001]]", "[[A260001 Q1 planning]]", "[[Q1 planning]]", "[[Person name]]" or "[[Note title]]". */
export async function resolveLink(db: DB, text: string): Promise<LinkTarget | null> {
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
