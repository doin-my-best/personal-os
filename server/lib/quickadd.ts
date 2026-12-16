/*
 * Quick add in plain words: "Lunch with Pat Friday at noon #family" becomes a title, a date, maybe a
 * time, an area, and people. Pure and self-contained so the Calendar page can preview as you type and
 * the server and tests can use the very same rules.
 */

export type QuickArea = { id: string; name: string };
export type QuickPerson = { id: string; name: string };

export type Quick = {
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, or null for an all-day event. */
  startTime: string | null;
  endTime: string | null;
  area: string | null;
  people: QuickPerson[];
  /** Which parts came from the words, for the preview chips. */
  found: { date: boolean; time: boolean; area: boolean; people: boolean };
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_RE = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/* ---------- date math on YYYY-MM-DD, free of time zones ---------- */

const toUTC = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
};
const fromUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const plusDays = (d: string, n: number) => fromUTC(toUTC(d) + n * 86_400_000);
const weekday = (d: string) => new Date(toUTC(d)).getUTCDay();
const pad = (n: number) => String(n).padStart(2, '0');
const realDate = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= last ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const dayIndex = (word: string) => WEEKDAYS.findIndex((w) => w.startsWith(word.slice(0, 3).toLowerCase()));

/** The next given weekday on or after `from`. */
const upcoming = (from: string, dow: number) => plusDays(from, (dow - weekday(from) + 7) % 7);

/* ---------- times ---------- */

/** "3", "3:30", "15:00" with an optional am/pm, as minutes after midnight. `guess` handles a bare hour. */
function clock(h: number, m: number, mer: string | undefined, guess: boolean) {
  if (h > 23 || m > 59) return null;
  const ap = mer?.toLowerCase().replace(/\./g, '');
  if (ap === 'am' || ap === 'a') return (h % 12) * 60 + m;
  if (ap === 'pm' || ap === 'p') return ((h % 12) + 12) * 60 + m;
  if (h >= 13 || h === 0) return h * 60 + m;
  // A bare hour: 1 to 7 reads as afternoon or evening ("dinner at 7"), 8 to 11 as morning, 12 as noon.
  if (guess) return h === 12 ? 720 + m : h <= 7 ? (h + 12) * 60 + m : h * 60 + m;
  return h * 60 + m;
}
const hhmm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

const T = '(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?|a|p)?';

type Cut = { text: string };
/** Find a pattern, hand back its match, and cut it out of the working text. */
function take(c: Cut, re: RegExp) {
  const m = c.text.match(re);
  if (!m || m.index === undefined) return null;
  c.text = `${c.text.slice(0, m.index)} ${c.text.slice(m.index + m[0].length)}`;
  return m;
}

function parseTime(c: Cut): { start: number; end: number } | null {
  // A range: "from 2 to 3pm", "2-3pm", "2pm - 3:30pm", "11 to 1pm".
  const range = take(c, new RegExp(`(?:^|\\s)(?:from\\s+|at\\s+)?${T}\\s*(?:-|–|—|to|until|till)\\s*${T}(?=\\s|$|[,.!?])`, 'i'));
  if (range) {
    const [, h1, m1, a1, h2, m2, a2] = range;
    let end = clock(Number(h2), Number(m2 ?? 0), a2, !a2);
    let start = clock(Number(h1), Number(m1 ?? 0), a1 ?? a2, false);
    if (start === null || end === null) return null;
    // "2-3pm": the pm carries back. "11-1pm": the start stays morning.
    if (!a1 && a2 && start > end) start -= 720;
    if (!a1 && !a2) start = clock(Number(h1), Number(m1 ?? 0), undefined, true)!;
    if (end <= start && !a2) end += 720;
    if (end <= start) return null;
    return { start, end: Math.min(end, 23 * 60 + 59) };
  }
  const word = take(c, /(?:^|\s)(?:at\s+)?(noon|midday|midnight)(?=\s|$|[,.!?])/i);
  if (word) {
    const start = word[1].toLowerCase() === 'midnight' ? 0 : 720;
    return { start, end: start + 60 };
  }
  // "at 3", "at 3:30", "3pm", "9:30am", "15:00". A bare number needs "at" or a colon, so "2 tickets" stays.
  const one =
    take(c, new RegExp(`(?:^|\\s)at\\s+${T}(?=\\s|$|[,.!?])`, 'i')) ??
    take(c, /(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\s|$|[,.!?])/i) ??
    take(c, /(?:^|\s)(\d{1,2}):(\d{2})()(?=\s|$|[,.!?])/);
  if (one) {
    const [, h, m, a] = one;
    const start = clock(Number(h), Number(m ?? 0), a || undefined, !a);
    if (start === null) return null;
    return { start, end: Math.min(start + 60, 23 * 60 + 59) };
  }
  return null;
}

/* ---------- dates ---------- */

/** Full weekday names only, for task titles, where "sun" or "sat" are more likely words than days. */
const FULL_DAY_RE = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday)';

function parseDate(c: Cut, today: string, dayRe = DAY_RE): string | null {
  if (take(c, /(?:^|\s)(?:the\s+)?day\s+after\s+tomorrow(?=\s|$|[,.!?])/i)) return plusDays(today, 2);
  if (take(c, /(?:^|\s)(?:tomorrow|tmrw|tmw)(?=\s|$|[,.!?])/i)) return plusDays(today, 1);
  if (take(c, /(?:^|\s)(?:today|tonight|this\s+evening|this\s+afternoon|this\s+morning)(?=\s|$|[,.!?])/i)) return today;

  const inN = take(c, /(?:^|\s)in\s+(\d{1,3}|a|an|one|two|three)\s+(day|days|week|weeks)(?=\s|$|[,.!?])/i);
  if (inN) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
    const n = words[inN[1].toLowerCase()] ?? Number(inN[1]);
    return plusDays(today, inN[2].toLowerCase().startsWith('week') ? n * 7 : n);
  }

  // "next Tuesday": the one in the week after this one (weeks start Sunday).
  const next = take(c, new RegExp(`(?:^|\\s)next\\s+${dayRe}(?=\\s|$|[,.!?])`, 'i'));
  if (next) {
    const d = upcoming(plusDays(today, 1), dayIndex(next[1]));
    const endOfWeek = plusDays(today, 6 - weekday(today));
    return d <= endOfWeek ? plusDays(d, 7) : d;
  }
  const dow = take(c, new RegExp(`(?:^|\\s)(?:on\\s+|this\\s+)?${dayRe}(?=\\s|$|[,.!?])`, 'i'));
  if (dow) return upcoming(today, dayIndex(dow[1]));

  const [ty] = today.split('-').map(Number);
  /** A month and day with no year means the next one: today or later. */
  const ahead = (m: number, d: number, y?: number) => {
    if (y !== undefined) return realDate(y < 100 ? 2000 + y : y, m, d);
    const thisYear = realDate(ty, m, d);
    if (thisYear && thisYear >= today) return thisYear;
    return realDate(ty + 1, m, d);
  };

  const iso = take(c, /(?:^|\s)(?:on\s+)?(\d{4})-(\d{2})-(\d{2})(?=\s|$|[,.!?])/);
  if (iso) return realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const md = take(c, new RegExp(`(?:^|\\s)(?:on\\s+)?${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?=\\s|$|[,.!?])`, 'i'));
  if (md) return ahead(MONTHS.indexOf(md[1].slice(0, 3).toLowerCase()) + 1, Number(md[2]), md[3] ? Number(md[3]) : undefined);
  const dm = take(c, new RegExp(`(?:^|\\s)(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:,?\\s+(\\d{4}))?(?=\\s|$|[,.!?])`, 'i'));
  if (dm) return ahead(MONTHS.indexOf(dm[2].slice(0, 3).toLowerCase()) + 1, Number(dm[1]), dm[3] ? Number(dm[3]) : undefined);
  const slash = take(c, /(?:^|\s)(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?=\s|$|[,.!?])/);
  if (slash) return ahead(Number(slash[1]), Number(slash[2]), slash[3] ? Number(slash[3]) : undefined);
  return null;
}

/* ---------- areas and people ---------- */

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function parseArea(c: Cut, areas: QuickArea[]): string | null {
  const tags = [...c.text.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu)];
  for (const t of tags) {
    const key = squash(t[1]);
    const hit = areas.find((a) => squash(a.id) === key || squash(a.name) === key) ?? areas.find((a) => squash(a.name).startsWith(key) && key.length >= 3);
    if (hit) {
      c.text = c.text.replace(t[0], ' ');
      return hit.id;
    }
  }
  return null;
}

function parsePeople(c: Cut, people: QuickPerson[]): QuickPerson[] {
  const m = c.text.match(/(?:^|\s)with\s+(.+)$/i);
  if (!m || m.index === undefined) return [];
  const words = m[1].split(/\s+/);
  const found: QuickPerson[] = [];
  let i = 0;
  let used = 0;
  while (i < words.length) {
    const w = words[i];
    if (/^(and|&|,)$/i.test(w)) {
      i++;
      continue;
    }
    let hit: QuickPerson | undefined;
    let len = 0;
    // Longest name first: "Pat Smith" beats "Pat".
    for (let n = Math.min(4, words.length - i); n >= 1 && !hit; n--) {
      const phrase = squash(words.slice(i, i + n).join(' '));
      if (!phrase) continue;
      hit = people.find((p) => squash(p.name) === phrase) ?? (n === 1 ? people.find((p) => squash(p.name.split(/\s+/)[0]) === phrase) : undefined);
      if (hit) len = n;
    }
    if (!hit) break;
    if (!found.some((p) => p.id === hit!.id)) found.push(hit);
    i += len;
    used = i;
  }
  if (!found.length) return [];
  // Keep the names in the title ("Lunch with Pat") but drop anything trailing that we took.
  const rest = words.slice(used).join(' ');
  c.text = `${c.text.slice(0, m.index)}${m[0].slice(0, m[0].length - m[1].length)}${words.slice(0, used).join(' ')} ${rest}`;
  return found;
}

/* ---------- the whole thing ---------- */

export function parseQuick(input: string, opts: { today: string; areas?: QuickArea[]; people?: QuickPerson[] }): Quick {
  const c: Cut = { text: ` ${input.replace(/\s+/g, ' ').trim()} ` };
  const area = parseArea(c, opts.areas ?? []);
  const time = parseTime(c);
  const date = parseDate(c, opts.today);
  // People last, so a trailing "with Pat" isn't confused with dates or times after it.
  const people = parsePeople(c, opts.people ?? []);
  let title = c.text
    .replace(/\s+/g, ' ')
    .replace(/(?:\s+(?:on|at|from|this|next|by))+\s*$/i, '')
    .replace(/^\s*(?:on|at)\s+/i, '')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/^[\s,.-]+|[\s,-]+$/g, '')
    .trim();
  if (title) title = title[0].toUpperCase() + title.slice(1);
  return {
    title,
    date: date ?? opts.today,
    startTime: time ? hhmm(time.start) : null,
    endTime: time ? hhmm(time.end) : null,
    area,
    people,
    found: { date: !!date, time: !!time, area: !!area, people: people.length > 0 },
  };
}

/**
 * A task's when and how, read from its words: "Call the bank friday at 3pm !", "Renew passport by dec 12",
 * "Water plants in 3 days". Hands back the title without those words, the date and time (null when not named),
 * and whether a standalone "!" marked it a priority. A time with no day means today.
 */
export function parseTaskWhen(input: string, today: string): { title: string; date: string | null; time: string | null; flagged: boolean } {
  let text = ` ${input.replace(/\s+/g, ' ').trim()} `;
  // Priority: a standalone "!" (or "!!", "!!!"), or "p1", anywhere in the line.
  const PRI = /\s(?:!{1,3}|p1)(?=\s)/gi;
  const flagged = PRI.test(text);
  if (flagged) text = text.replace(PRI, ' ');
  const c: Cut = { text };
  const t = parseTime(c);
  let date = parseDate(c, today, FULL_DAY_RE);
  if (t && !date) date = today;
  const title = c.text
    .replace(/\s+/g, ' ')
    .replace(/(?:\s+(?:on|by|due|this|next|at))+\s*$/i, '')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/^[\s,.-]+|[\s,-]+$/g, '')
    .trim();
  // A line that's only a date or time isn't a task title: keep the words as typed.
  if (!title) return { title: input.replace(/(^|\s)(?:!{1,3}|p1)(?=\s|$)/gi, ' ').trim() || input.trim(), date: null, time: null, flagged };
  return { title, date, time: t ? hhmm(t.start) : null, flagged };
}
