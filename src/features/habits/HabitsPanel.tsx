import { type CSSProperties, useState } from 'react';
import { Link } from 'react-router-dom';
import { type Habit, useAct } from '../../api';
import { useAreas } from '../../areas';
import { Icon } from '../../components/Icon';
import { buzz, reducedMotion } from '../finish';
import './habits.css';

/**
 * Today's habits. A once-a-day habit is a single circle to fill. A count shows "3 of 8 glasses" with a ring
 * that fills toward the goal, a + to add one, and a − to take one back. Each one shows its streak, kindly.
 */
export function HabitsPanel({ habits, date }: { habits: Habit[]; date: string }) {
  const act = useAct();
  if (!habits.length) return null;
  const log = (h: Habit, value: number) => act({ path: `/api/habits/${h.id}/log`, method: 'PUT', body: { date, value: Math.max(0, value) } });
  return (
    <section className="section panel">
      <h2 className="h2 panel-head">
        Habits
        <span className="grow" />
        <Link to="/settings/habits" className="panel-act" aria-label="Edit habits" title="Edit habits">
          <Icon name="settings" size={16} />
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

function HabitRow({ h, onLog }: { h: Habit; onLog: (value: number) => unknown }) {
  const areas = useAreas();
  const [pop, setPop] = useState(0);
  const met = h.today >= h.target;
  const color = h.area ? areas.color(h.area) : 'var(--accent)';
  const celebrate = (reached: boolean) => {
    if (!reached) return;
    buzz();
    if (!reducedMotion()) setPop((n) => n + 1);
  };

  const unit = h.unit || '';
  const countLabel = `${h.today} of ${h.target}${unit ? ` ${unit}` : ''}`;
  const tap = () => {
    if (h.kind === 'check') {
      celebrate(!met);
      void onLog(met ? 0 : 1);
    } else {
      celebrate(h.today + 1 === h.target);
      void onLog(h.today + 1);
    }
  };

  return (
    <li className={`hb-row${met ? ' met' : ''}`} style={{ '--hb': color } as CSSProperties}>
      <button
        type="button"
        className="hb-tap"
        onClick={tap}
        aria-pressed={h.kind === 'check' ? met : undefined}
        aria-label={h.kind === 'check' ? `${h.name}: ${met ? 'done today. Tap to undo.' : 'not yet. Tap when done.'}` : `${h.name}: ${countLabel}. Add one.`}
      >
        <span key={pop} className={`hb-mark${pop ? ' pop' : ''}`} aria-hidden="true">
          {h.kind === 'check' ? <CheckMark done={met} /> : <Ring value={h.today} target={h.target} />}
        </span>
        <span className="hb-text">
          <span className="hb-name">{h.name}</span>
          {h.kind === 'count' && <span className="hb-of">{countLabel}</span>}
          <StreakLine h={h} met={met} />
        </span>
      </button>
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

function CheckMark({ done }: { done: boolean }) {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28">
      <circle cx="14" cy="14" r="12" className="hb-circle" />
      {done && <path d="M8.5 14.5l3.5 3.5 7.5-8" className="hb-tick" />}
    </svg>
  );
}

/** A ring that fills toward the goal, with the count in the middle. */
function Ring({ value, target }: { value: number; target: number }) {
  const r = 12;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, value / Math.max(1, target));
  return (
    <svg viewBox="0 0 28 28" width="28" height="28">
      <circle cx="14" cy="14" r={r} className="hb-ring-bg" />
      {p > 0 && <circle cx="14" cy="14" r={r} className="hb-ring" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 14 14)" />}
      {p >= 1 ? <path d="M8.5 14.5l3.5 3.5 7.5-8" className="hb-tick on-ring" /> : <text x="14" y="18" textAnchor="middle" className="hb-num">{value}</text>}
    </svg>
  );
}

/** Warm, never scolding: celebrate a run, nudge to keep one going, and otherwise stay quiet. */
function StreakLine({ h, met }: { h: Habit; met: boolean }) {
  const { current, best, atRisk } = h.streak;
  if (met && current >= 2) {
    return (
      <span className="hb-streak hot">
        <Icon name="flame" size={13} className="hb-flame" />
        {current}-day streak
      </span>
    );
  }
  if (atRisk && current >= 2) {
    return (
      <span className="hb-streak">
        <Icon name="flame" size={13} className="hb-flame" />
        Keep your {current}-day streak going
      </span>
    );
  }
  if (met && current === 1) return <span className="hb-streak">Day one. Nice start.</span>;
  if (!met && current === 0 && best >= 3) return <span className="hb-streak quiet">Start a new streak today</span>;
  if (h.note) return <span className="hb-streak quiet">{h.note}</span>;
  return null;
}
