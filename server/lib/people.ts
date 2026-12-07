import { addDays } from './dates.js';

/** The optional details a person can have. Which ones show is chosen per area. */
export const PERSON_FIELDS = [
  'email',
  'phone',
  'title',
  'organization',
  'address',
  'nickname',
  'pronouns',
  'howMet',
  'website',
  'partner',
  'kids',
  'dates',
] as const;
export type PersonFieldKey = (typeof PERSON_FIELDS)[number];

/** On for an area until you change it. */
export const DEFAULT_PERSON_FIELDS: PersonFieldKey[] = ['email', 'phone'];

/** Keep in touch choices, in weeks. */
export const KEEP_IN_TOUCH_WEEKS = [1, 2, 4, 8, 12] as const;

/** "Ada Lovelace" from its parts; a person with no last name is just their first. */
export const displayName = (first: string, last?: string | null) => [first.trim(), (last ?? '').trim()].filter(Boolean).join(' ');

/** Split a full name on its last space: "Mary Ann Smith" is Mary Ann, Smith. One word is a first name. */
export function splitName(name: string): {
  firstName: string;
  lastName: string | null;
} {
  const n = name.trim().replace(/\s+/g, ' ');
  const at = n.lastIndexOf(' ');
  return at < 0 ? { firstName: n, lastName: null } : { firstName: n.slice(0, at), lastName: n.slice(at + 1) };
}

/** The fields that show for an area: what's saved for it, or the defaults. */
export function fieldsFor(area: string | null | undefined, saved: Record<string, string[]>): PersonFieldKey[] {
  const list = area ? saved[area] : undefined;
  return (list ?? DEFAULT_PERSON_FIELDS).filter((f): f is PersonFieldKey => (PERSON_FIELDS as readonly string[]).includes(f));
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/**
 * Who's due for a catch up. The last contact is the latest of a "We caught up" tap and a past event together;
 * someone with neither counts from when they were added. Due once that many weeks have passed.
 */
export function dueToCatchUp<
  P extends {
    keepInTouchWeeks: number | null;
    lastCaughtUp: string | null;
    addedOn: string;
    lastEvent: string | null;
  },
>(people: P[], today: string): (P & { lastContact: string; daysSince: number })[] {
  const out: (P & { lastContact: string; daysSince: number })[] = [];
  for (const p of people) {
    if (!p.keepInTouchWeeks) continue;
    const pastEvent = p.lastEvent && p.lastEvent <= today ? p.lastEvent : null;
    const lastContact =
      [p.lastCaughtUp, pastEvent]
        .filter((d): d is string => !!d)
        .sort()
        .pop() ?? p.addedOn;
    const daysSince = daysBetween(lastContact, today);
    if (lastContact <= addDays(today, -p.keepInTouchWeeks * 7)) out.push({ ...p, lastContact, daysSince });
  }
  return out.sort((a, b) => b.daysSince - a.daysSince);
}
