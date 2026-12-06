import type { CSSProperties } from 'react';
import type { Habit } from '../../api';

type Day = { date: string; value: number; scheduled: boolean };

const WEEKDAY = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const dow = (date: string) => new Date(`${date}T12:00:00`).getDay();
const pretty = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/**
 * A habit's last weeks as a calendar grid: one column per week, Sunday at the top. Met days fill with the
 * habit's color, partly-done counts are a lighter tint, missed scheduled days are plain, and days the habit
 * doesn't apply to are hatched.
 */
export function HistoryGrid({ h }: { h: Habit }) {
  const days = h.history ?? [];
  if (!days.length) return null;
  // Pad the front so the first column starts on a Sunday.
  const cells: (Day | null)[] = [...Array<null>(dow(days[0].date)).fill(null), ...days];
  const weeks: (Day | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const last = days[days.length - 1].date;
  const state = (d: Day) => (!d.scheduled ? 'off' : d.value >= h.target ? 'met' : d.value > 0 ? 'part' : 'miss');
  const word = { off: 'not scheduled', met: 'done', part: 'partly done', miss: 'not done' };
  return (
    <div className="hg" role="img" aria-label={`${h.name}, the last ${weeks.length} weeks: ${days.filter((d) => d.scheduled && d.value >= h.target).length} days done`}>
      <div className="hg-days" aria-hidden="true">
        {WEEKDAY.map((w, i) => (
          <span key={i}>{i % 2 ? w : ''}</span>
        ))}
      </div>
      <div className="hg-weeks" aria-hidden="true">
        {weeks.map((w, i) => (
          <div key={i} className="hg-week">
            {w.map((d, j) =>
              d ? (
                <span
                  key={d.date}
                  className={`hg-cell ${state(d)}${d.date === last ? ' today' : ''}`}
                  style={state(d) === 'part' ? ({ '--p': Math.min(1, d.value / Math.max(1, h.target)) } as CSSProperties) : undefined}
                  title={`${pretty(d.date)}: ${state(d) === 'part' ? `${d.value} of ${h.target}` : word[state(d)]}`}
                />
              ) : (
                <span key={`pad${j}`} className="hg-cell pad" />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** "23 of 26 days" for the scheduled days so far this month. */
export function monthRate(h: Habit) {
  const days = h.history ?? [];
  if (!days.length) return '';
  const month = days[days.length - 1].date.slice(0, 7);
  const these = days.filter((d) => d.date.startsWith(month) && d.scheduled);
  const met = these.filter((d) => d.value >= h.target).length;
  return `${met} of ${these.length} ${these.length === 1 ? 'day' : 'days'}`;
}
