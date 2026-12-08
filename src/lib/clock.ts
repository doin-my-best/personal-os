/** Reading and showing times of day, as "HH:MM" (24-hour). */

export const toMin = (v: string) => {
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
};
export const toHHMM = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** "3:30 PM" from "15:30". */
export function formatClock(v: string) {
  if (!v) return '';
  const m = toMin(v);
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export const duration = (min: number) => {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h} hr ${r} min` : `${h} hr`;
};

/**
 * Reads a typed time. A bare hour with no am or pm leans toward the day: 1 to 6 is afternoon, 7 to 11 is morning.
 * Returns "HH:MM", or null when it can't tell.
 */
export function parseClock(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, '').replace(/\./g, ':');
  if (!s) return null;
  if (s === 'noon') return '12:00';
  if (s === 'midnight') return '00:00';
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?(a|am|p|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59) return null;
  const ap = m[3]?.[0];
  if (ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ap === 'p' ? 12 : 0);
  } else if (h >= 1 && h <= 6 && !m[1].startsWith('0')) h += 12;
  else if (h > 23) return null;
  return toHHMM(h * 60 + min);
}
// Three and four digit runs ("330", "1530") come in as one number: split off the last two as minutes.
export const normalizeClock = (raw: string) => raw.trim().replace(/^(\d{1,2})(\d{2})(\s*[ap]m?)?$/i, '$1:$2$3');


/** When the start moves, the end moves with it, keeping the same length (an hour if the old end wasn't after it). */
export function shiftEnd(oldStart: string | null | undefined, oldEnd: string | null | undefined, newStart: string): string {
  const len = oldStart && oldEnd && toMin(oldEnd) > toMin(oldStart) ? toMin(oldEnd) - toMin(oldStart) : 60;
  return toHHMM(Math.min(toMin(newStart) + len, 23 * 60 + 59));
}
