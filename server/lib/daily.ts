import { getSetting } from './settings.js';

/** What a new daily note starts with (an outline: bold top-level bullets are sections); changeable in Settings. Empty unless you set one. */
export const DEFAULT_DAILY_TEMPLATE = '';

/** The owner's sections from before the default went blank, kept for them so their daily notes don't change. */
export const OWNER_DAILY_TEMPLATE = '- **Professional**\n- **Personal**\n';

export async function dailyTemplate(): Promise<string> {
  return getSetting('dailyTemplate', DEFAULT_DAILY_TEMPLATE);
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const TOP_BULLET = /^[-*+][ \t]+(.*)$/;
const plain = (s: string) => s.replace(/^\*\*(.*)\*\*$/, '$1').trim().toLowerCase();

/**
 * Adds a bullet under a section of a daily note: as the last child of a top-level bullet with
 * that text (outline notes), or at the end of a markdown heading's section (older notes).
 * With no section, or one that isn't there, it goes at the end as a top-level bullet.
 */
export function insertUnderHeading(body: string, heading: string | null | undefined, text: string): string {
  const item = text.trim();
  if (!body.trim()) return `- ${item}\n`;
  const lines = body.replace(/\s+$/, '').split('\n');
  const want = heading?.trim().toLowerCase();
  if (want) {
    // Outline: a top-level bullet named like the section; add after its last descendant.
    for (let i = 0; i < lines.length; i++) {
      const b = TOP_BULLET.exec(lines[i]);
      if (!b || plain(b[1]) !== want) continue;
      let j = i;
      while (j + 1 < lines.length && /^[ \t]/.test(lines[j + 1])) j++;
      lines.splice(j + 1, 0, `\t- ${item}`);
      return `${lines.join('\n')}\n`;
    }
    // Markdown headings.
    for (let i = 0; i < lines.length; i++) {
      const h = HEADING.exec(lines[i]);
      if (!h || plain(h[2]) !== want) continue;
      const level = h[1].length;
      let end = lines.length;
      for (let k = i + 1; k < lines.length; k++) {
        const m = HEADING.exec(lines[k]);
        if (m && m[1].length <= level) {
          end = k;
          break;
        }
      }
      let last = i;
      for (let k = i + 1; k < end; k++) if (lines[k].trim()) last = k;
      lines.splice(last + 1, 0, `- ${item}`);
      if (last + 2 < lines.length && HEADING.test(lines[last + 2])) lines.splice(last + 2, 0, '');
      return `${lines.join('\n')}\n`;
    }
  }
  return `${lines.join('\n')}\n- ${item}\n`;
}
