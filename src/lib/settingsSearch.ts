/**
 * Settings search: a small index of every Settings group, tile, and the main options inside each page, so the
 * app's search (and the field on Settings) can jump straight to "font", "dark", or "quiet hours".
 *
 * The index itself is built from Settings' own data (see `settingsDocs` in pages/Settings), so it stays in step
 * as settings come and go. This file only holds the matching, with no React, so it's easy to test.
 */

export type SettingDoc = {
  /** Unique, stable key. */
  id: string;
  /** What it's called on screen. */
  title: string;
  /** Where it lives, for the small breadcrumb: ["Experience", "Sound and haptics"]. */
  path: string[];
  /** Where to go. */
  to?: string;
  /** A spot on that page to scroll to and flash. */
  hash?: string;
  /** For tiles that do something instead of opening a page (the tour, Send a message). */
  action?: string;
  icon: string;
  color: string;
  /** Other words people might type for it. */
  words?: string;
  /** Hidden unless this feature is on. */
  feature?: string;
  /** Only the owner sees it. */
  owner?: boolean;
};

export type SearchContext = { on: (feature: string) => boolean; isOwner: boolean };

/** Lowercase, straight apostrophes, no punctuation, so "Don’t" and "dont" and "24-hour" all line up. */
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’‘']/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A short id for a label: "Week starts on" becomes "week-starts-on". */
export const slug = (s: string) => norm(s).replace(/ /g, '-');

/** Only what this person can see: features they have on, and owner-only tiles for the owner. */
export function visibleDocs(docs: SettingDoc[], ctx: SearchContext) {
  return docs.filter((d) => (!d.feature || ctx.on(d.feature)) && (!d.owner || ctx.isOwner));
}

/**
 * The best matches for what was typed. Every word typed has to start a word somewhere in the setting's name,
 * its breadcrumb, or its other words. Names that match count more than other words, and a setting whose name
 * starts with what you typed comes first.
 */
export function searchSettings(docs: SettingDoc[], q: string, ctx: SearchContext, limit = 8): SettingDoc[] {
  const query = norm(q);
  if (!query) return [];
  const terms = query.split(' ');
  const scored: { d: SettingDoc; score: number }[] = [];
  for (const d of visibleDocs(docs, ctx)) {
    const title = norm(d.title);
    const titleWords = title.split(' ');
    const rest = `${norm(d.words ?? '')} ${norm(d.path.join(' '))}`.split(' ').filter(Boolean);
    let score = 0;
    let ok = true;
    for (const t of terms) {
      if (titleWords.some((w) => w.startsWith(t))) score += 10;
      else if (rest.some((w) => w.startsWith(t))) score += 4;
      else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (title === query) score += 40;
    // A tile whose name starts with what you typed beats an option inside it ("sound" finds Sound and haptics).
    else if (title.startsWith(query)) score += d.hash ? 25 : 28;
    scored.push({ d, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.d.title.length - b.d.title.length)
    .slice(0, limit)
    .map((x) => x.d);
}
