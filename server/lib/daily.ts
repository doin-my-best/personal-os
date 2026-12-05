import { getSetting } from './settings.js';

/** What a new daily note starts with; changeable in Settings. */
export const DEFAULT_DAILY_TEMPLATE = '## Professional\n\n## Personal\n';

export async function dailyTemplate(): Promise<string> {
  return getSetting('dailyTemplate', DEFAULT_DAILY_TEMPLATE);
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

/**
 * Adds a line at the end of a heading's section (after its last non-blank line, before the next
 * heading at the same or a higher level). With no heading, or one that isn't there, it goes at the end.
 */
export function insertUnderHeading(body: string, heading: string | null | undefined, line: string): string {
  if (!body.trim()) return `${line}\n`;
  const lines = body.replace(/\s+$/, '').split('\n');
  let at = -1;
  let level = 0;
  if (heading?.trim()) {
    const want = heading.trim().toLowerCase();
    for (let i = 0; i < lines.length; i++) {
      const m = HEADING.exec(lines[i]);
      if (m && m[2].trim().toLowerCase() === want) {
        at = i;
        level = m[1].length;
        break;
      }
    }
  }
  if (at === -1) return `${lines.join('\n')}\n${line}\n`;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    const m = HEADING.exec(lines[i]);
    if (m && m[1].length <= level) {
      end = i;
      break;
    }
  }
  let last = at;
  for (let i = at + 1; i < end; i++) if (lines[i].trim()) last = i;
  lines.splice(last + 1, 0, line);
  // Keep a blank line before the next heading.
  if (last + 2 < lines.length && HEADING.test(lines[last + 2])) lines.splice(last + 2, 0, '');
  return `${lines.join('\n')}\n`;
}
