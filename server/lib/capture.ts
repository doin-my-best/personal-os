/** Kept free of server-only imports, so the app can read a capture the same way (and show it at once). */
import { parseTaskWhen } from './quickadd.js';

/** The areas a #tag can name, matched by id or by name (spaces and dashes optional). */
export type AreaRef = { id: string; name: string };
export const LIST_PREFIXES: Record<string, string> = {
  watch: 'Watch',
  read: 'Read',
  listen: 'Listen',
  play: 'Play',
  game: 'Games',
  games: 'Games',
  grocery: 'Groceries',
  groceries: 'Groceries',
  g: 'Groceries',
};

export type Parsed =
  | { kind: 'list'; list: string; title: string }
  | { kind: 'note'; title: string }
  | { kind: 'task'; title: string; area: string | null; dueDate: string | null; dueTime: string | null; flagged: boolean };

/**
 * Quick capture shorthand:
 *   "watch: Severance"        -> Watch list (also read:, listen:, play:, games:, groceries: or g:)
 *   "note: idea for ..."      -> a new note
 *   "call plumber #home tomorrow !" -> task in Home, dated tomorrow, flagged ("friday", "dec 12", "in 3 days" work too)
 * Anything else lands in the Inbox.
 */
export function parseCapture(raw: string, today: string, areas: AreaRef[] = []): Parsed {
  const text = raw.trim().replace(/\s+/g, ' ');
  const prefix = text.match(/^([a-z]+):\s*(.+)$/i);
  if (prefix) {
    const key = prefix[1].toLowerCase();
    if (LIST_PREFIXES[key]) return { kind: 'list', list: LIST_PREFIXES[key], title: prefix[2].trim() };
    if (key === 'note') return { kind: 'note', title: prefix[2].trim() };
  }

  let title = text;
  let area: string | null = null;
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const byTag = new Map<string, string>();
  for (const a of areas) {
    byTag.set(squash(a.name), a.id);
    byTag.set(squash(a.id), a.id);
  }
  let dueDate: string | null = null;
  let dueTime: string | null = null;
  let flagged = false;

  title = title.replace(/(^|\s)#([a-z0-9][a-z0-9_-]*)(?=\s|$)/gi, (m, sp, tag) => {
    const id = byTag.get(squash(tag));
    if (id && !area) {
      area = id;
      return sp;
    }
    return m;
  });
  if (/(^|\s)!(\s|$)/.test(title)) {
    flagged = true;
    title = title.replace(/(^|\s)!(?=\s|$)/g, ' ');
  }
  // Plain-words dates anywhere in the line: "today", "friday", "next tuesday", "dec 12", "in 3 days".
  const when = parseTaskWhen(title, today);
  if (when.date) {
    dueDate = when.date;
    dueTime = when.time;
    title = when.title;
  }
  title = title.replace(/\s+/g, ' ').trim();
  return { kind: 'task', title: (title || text).slice(0, 200), area, dueDate, dueTime, flagged };
}
