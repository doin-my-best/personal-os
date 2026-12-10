/** Reading and showing times of day, as "HH:MM" (24-hour). */

export const toMin = (v: string) => {
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
};
export const toHHMM = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/* ---------- 12 or 24 hour, set in Settings › Appearance; remembered on the device so the first paint matches ---------- */

let hour24 = (() => {
  try {
    return localStorage.getItem('pos-clock') === '24';
  } catch {
    return false;
  }
})();
export const is24 = () => hour24;
export function setClock24(v: boolean) {
  hour24 = v;
  try {
    localStorage.setItem('pos-clock', v ? '24' : '12');
  } catch {
    /* private mode */
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A time of day from minutes after midnight. 12 hour: "3:30 PM", and "3 PM" on the hour unless `full`.
 * 24 hour: always "15:30".
 */
export function fmtMinutes(min: number, { full = false }: { full?: boolean } = {}) {
  const h = Math.floor(min / 60) % 24;
  const m = Math.round(min % 60);
  if (hour24) return `${pad(h)}:${pad(m)}`;
  const ap = h < 12 ? 'AM' : 'PM';
  return !full && !m ? `${h % 12 || 12} ${ap}` : `${h % 12 || 12}:${pad(m)} ${ap}`;
}
/** From "HH:MM". */
export const fmtHHMM = (v: string | null | undefined, o?: { full?: boolean }) => (v ? fmtMinutes(toMin(v), o) : '');
/** From a Date, in local time. */
export const fmtDate = (d: Date, o?: { full?: boolean }) => fmtMinutes(d.getHours() * 60 + d.getMinutes(), o);

/** "3:30 PM" (or "15:30") from "15:30". */
export const formatClock = (v: string) => fmtHHMM(v, { full: true });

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

/** New events run 30 minutes, never past the end of the day. */
export const plus30 = (t: string) => toHHMM(Math.min(24 * 60 - 1, toMin(t) + 30));
/** Where a new event starts when nothing says otherwise: the next whole hour today, 9 AM on any other day. */
export function eventStart(date: string, todayIso: string) {
  if (date !== todayIso) return '09:00';
  return toHHMM(Math.min(23, new Date().getHours() + 1) * 60);
}
