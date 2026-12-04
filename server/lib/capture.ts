import { AREAS, type Area } from '../db/schema.js';
import { addDays } from './dates.js';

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
  | { kind: 'task'; title: string; area: Area | null; dueDate: string | null; flagged: boolean };

/**
 * Quick capture shorthand:
 *   "watch: Severance"        -> Watch list (also read:, listen:, play:, games:, groceries: or g:)
 *   "note: idea for ..."      -> a new note
 *   "call plumber #home tomorrow !" -> task in Home, dated tomorrow, flagged
 * Anything else lands in the Inbox.
 */
export function parseCapture(raw: string, today: string): Parsed {
  const text = raw.trim().replace(/\s+/g, ' ');
  const prefix = text.match(/^([a-z]+):\s*(.+)$/i);
  if (prefix) {
    const key = prefix[1].toLowerCase();
    if (LIST_PREFIXES[key]) return { kind: 'list', list: LIST_PREFIXES[key], title: prefix[2].trim() };
    if (key === 'note') return { kind: 'note', title: prefix[2].trim() };
  }

  let title = text;
  let area: Area | null = null;
  let dueDate: string | null = null;
  let flagged = false;

  title = title.replace(/(^|\s)#([a-z]+)\b/gi, (m, sp, tag) => {
    const t = tag.toLowerCase() as Area;
    if ((AREAS as readonly string[]).includes(t)) {
      area = t;
      return sp;
    }
    return m;
  });
  if (/(^|\s)!(\s|$)/.test(title)) {
    flagged = true;
    title = title.replace(/(^|\s)!(?=\s|$)/g, ' ');
  }
  const when = title.match(/\s(today|tomorrow|tmrw)\s*$/i);
  if (when) {
    dueDate = when[1].toLowerCase() === 'today' ? today : addDays(today, 1);
    title = title.slice(0, when.index);
  }
  title = title.replace(/\s+/g, ' ').trim();
  return { kind: 'task', title: title || text, area, dueDate, flagged };
}
