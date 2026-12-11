import { type CSSProperties, useState } from 'react';
import { Link } from 'react-router-dom';
import { type Habit, useAct } from '../../api';
import { useAreas } from '../../areas';
import { Icon } from '../../components/Icon';
import { buzz, reducedMotion } from '../finish';
import './habits.css';

/**
 * Today's habits, compact: one line each. A once-a-day habit is a single circle to fill; a count is a ring
 * with the number, a + to add one, and a − to take one back. The streak is a small flame badge on the right.
 * The expand icon opens the Habits page, where the details, history, and editing live.
 */
export function HabitsPanel({ habits, date }: { habits: Habit[]; date: string }) {
  const log = useHabitLog(date);
  if (!habits.length) return null;
  return (
    <section className="section panel">
      <h2 className="h2 panel-head">
        Habits
        <span className="grow" />
        <Link to="/habits" className="panel-act" aria-label="Open habits" title="Open habits">
          <Icon name="expand" size={15} />
        </Link>
      </h2>
      <ul className="hb-list">
        {habits.map((h) => (
          <HabitRow key={h.id} h={h} onLog={(v) => log(h, v)} />
        ))}
      </ul>
    </section>
  );
}

/** Log a habit's value for a date (0 clears it). */
export function useHabitLog(date: string) {
  const act = useAct();
  return (h: Habit, value: number) => act({ path: `/api/habits/${h.id}/log`, method: 'PUT', body: { date, value: Math.max(0, value) } });
}

export const countLabel = (h: Habit) => `${h.today} of ${h.target}${h.unit ? ` ${h.unit}` : ''}`;

/**
 * One habit for today. Compact (Today) is a single fixed-height line with a streak badge; roomy (the Habits
 * page) adds "3 of 8 glasses" and the streak in words under the name.
 */
export function HabitRow({ h, onLog, roomy = false }: { h: Habit; onLog: (value: number) => unknown; roomy?: boolean }) {
  const areas = useAreas();
  const [pop, setPop] = useState(0);
  const met = h.today >= h.target;
  const color = h.area ? areas.color(h.area) : 'var(--accent)';
  const celebrate = (reached: boolean) => {
    if (!reached) return;
    buzz();
    if (!reducedMotion()) setPop((n) => n + 1);
  };
  const tap = () => {
    if (h.kind === 'check') {
      celebrate(!met);
      void onLog(met ? 0 : 1);
    } else {
      celebrate(h.today + 1 === h.target);
      void onLog(h.today + 1);
    }
  };
  const { current, best, atRisk } = h.streak;
  const label =
    h.kind === 'check'
      ? `${h.name}: ${met ? 'done today. Tap to undo.' : 'not yet. Tap when done.'}`
      : `${h.name}: ${countLabel(h)}. Add one.`;

  return (
    <li className={`hb-row${met ? ' met' : ''}${roomy ? ' roomy' : ''}`} style={{ '--hb': color } as CSSProperties}>
      <button type="button" className="hb-tap" onClick={tap} aria-pressed={h.kind === 'check' ? met : undefined} aria-label={label} title={h.kind === 'count' ? countLabel(h) : undefined}>
        <span key={pop} className={`hb-mark${pop ? ' pop' : ''}`} aria-hidden="true">
          {h.kind === 'check' ? <CheckMark done={met} /> : <Ring value={h.today} target={h.target} />}
        </span>
        <span className="hb-text">
          <span className="hb-name">{h.name}</span>
          {roomy && (
            <span className="hb-sub">
              {h.kind === 'count' && <span>{countLabel(h)}</span>}
              {current >= 1 && (
                <span className={met ? 'hot' : ''}>
                  {current}-day streak{best > current ? ` · best ${best}` : ''}
                </span>
              )}
              {current === 0 && best >= 2 && <span>Best {best} days</span>}
            </span>
          )}
        </span>
      </button>
      {!roomy && current >= 2 && (
        <span
          className={`hb-badge${met ? ' hot' : atRisk ? ' risk' : ''}`}
          title={met ? `${current}-day streak` : atRisk ? `Keep your ${current}-day streak going` : `${current}-day streak`}
          aria-label={met ? `${current}-day streak` : `${current}-day streak, still to do today`}
        >
          <Icon name="flame" size={12} />
          {current}
        </span>
      )}
      {h.kind === 'count' && (
        <span className="hb-count">
          {h.today > 0 && (
            <button type="button" className="hb-step" onClick={() => void onLog(h.today - 1)} aria-label={`Take one away from ${h.name}`}>
              <Icon name="minus" size={14} stroke={2.25} />
            </button>
          )}
          <button type="button" className="hb-step" onClick={tap} aria-label={`Add one to ${h.name}`}>
            <Icon name="plus" size={14} stroke={2.25} />
          </button>
        </span>
      )}
    </li>
  );
}

export function CheckMark({ done }: { done: boolean }) {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28">
      <circle cx="14" cy="14" r="12" className="hb-circle" />
      {done && <path d="M8.5 14.5l3.5 3.5 7.5-8" className="hb-tick" />}
    </svg>
  );
}

/** A ring that fills toward the goal, with the count in the middle. */
export function Ring({ value, target }: { value: number; target: number }) {
  const r = 12;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, value / Math.max(1, target));
  return (
    <svg viewBox="0 0 28 28" width="28" height="28">
      <circle cx="14" cy="14" r={r} className="hb-ring-bg" />
      {p > 0 && <circle cx="14" cy="14" r={r} className="hb-ring" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 14 14)" />}
      {p >= 1 ? (
        // Goal met: the same filled circle and check as a once-a-day habit.
        <>
          <circle cx="14" cy="14" r={r + 1.5} className="hb-ring-done" />
          <path d="M8.5 14.5l3.5 3.5 7.5-8" className="hb-tick" />
        </>
      ) : (
        <text x="14" y="18" textAnchor="middle" className="hb-num">
          {value}
        </text>
      )}
    </svg>
  );
}

/**
 * Today's habits as a tile: a title, and each habit as a pill (its check or ring, its name, and for a count how far
 * along it is). Pills wrap to fit any width. Tap to check off (or add one to a count); the Habits page has the rest.
 */
const HABIT_MAX = 8;

export function HabitOrbs({ habits, date }: { habits: Habit[]; date: string }) {
  const log = useHabitLog(date);
  const areas = useAreas();
  if (!habits.length) return null;
  const met = habits.filter((h) => h.today >= h.target).length;
  // With lots of habits: the ones still to do first, up to eight, then "+ more" for the rest.
  const ordered = habits.length > HABIT_MAX + 1 ? [...habits].sort((a, b) => Number(a.today >= a.target) - Number(b.today >= b.target)) : habits;
  const shown = ordered.length > HABIT_MAX + 1 ? ordered.slice(0, HABIT_MAX) : ordered;
  const more = habits.length - shown.length;
  return (
    <section className="section panel hb-tile">
      <h2 className="h2">
        <Link to="/habits" className="widget-title-link">
          Habits <Icon name="chevron" size={12} className="faint" />
        </Link>
        <span className="grow" />
        <span className="tile-aside">
          {met} of {habits.length}
        </span>
      </h2>
      <ul className="tile-pills">
        {shown.map((h) => {
          const done = h.today >= h.target;
          const tap = () => {
            if (h.kind === 'check') {
              if (!done) buzz();
              void log(h, done ? 0 : 1);
            } else {
              if (h.today + 1 === h.target) buzz();
              void log(h, h.today + 1);
            }
          };
          return (
            <li key={h.id} className={done ? 'met' : ''} style={{ '--hb': h.area ? areas.color(h.area) : 'var(--accent)' } as CSSProperties}>
              <button
                type="button"
                className="tile-pill"
                onClick={tap}
                aria-pressed={h.kind === 'check' ? done : undefined}
                aria-label={h.kind === 'check' ? `${h.name}: ${done ? 'done. Tap to undo.' : 'tap when done.'}` : `${h.name}: ${countLabel(h)}. Add one.`}
              >
                <span className="hb-mark">{h.kind === 'check' ? <CheckMark done={done} /> : <Ring value={h.today} target={h.target} />}</span>
                <span className="tile-pill-name">{h.name}</span>
                {h.kind !== 'check' && (
                  <span className="tile-pill-count">
                    {h.today}/{h.target}
                  </span>
                )}
              </button>
            </li>
          );
        })}
        {more > 0 && (
          <li>
            <Link to="/habits" className="tile-pill tile-pill-more">
              +{more} more
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}
