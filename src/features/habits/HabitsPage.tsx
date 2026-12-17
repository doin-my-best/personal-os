import { toBody } from '../../lib/toBody';
import { type CSSProperties, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { type Habit, today, useApi } from '../../api';
import { useAreas } from '../../areas';
import { Icon } from '../../components/Icon';
import { PageHeader } from '../../components/PageHeader';
import { buzz, reducedMotion } from '../finish';
import { CheckMark, Ring, countLabel, useHabitLog } from './HabitsPanel';
import './habits.css';

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const word = (n: number) => WORDS[n] ?? String(n);
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A warm line about today, never a scolding one. */
function cheer(todays: Habit[]) {
  const n = todays.length;
  const done = todays.filter((h) => h.today >= h.target).length;
  if (!n) return 'Nothing scheduled today. Rest counts too.';
  if (done === n) return n === 1 ? 'Done for today. Lovely.' : `${word(n)} for ${word(n).toLowerCase()} today. Lovely.`;
  if (n - done === 1) return "One more and today's a clean sweep.";
  if (!done) return 'A fresh day. Start with whichever feels easiest.';
  return `${word(done)} of ${n} done. Nice going.`;
}

const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);
const shift = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/**
 * Habits: the page for doing them. Each habit is a card you tap to check off (or count up), with its streak and
 * this week at a glance. Tapping a habit's name shows a simple summary of how it's gone. Adding and editing
 * habits lives in Settings → Habits.
 */
export function HabitsPage() {
  const d = today();
  const { data } = useApi<Habit[]>(`/api/habits?date=${d}`, ['habits-settings']);
  const log = useHabitLog(d);
  const [open, setOpen] = useState<Habit | null>(null);
  const active = (data ?? []).filter((h) => !h.archived);
  const todays = active.filter((h) => h.scheduledToday);
  // The open summary follows fresh data (a check-off while it's open updates it).
  const shown = open ? (active.find((h) => h.id === open.id) ?? open) : null;
  return (
    <div className="page habits-page">
      <PageHeader title="Habits" back={{ to: '/', label: 'Today' }} aside={<Link to="/settings/habits" className="ph-link">Manage habits</Link>} />
      {data && active.length > 0 && <p className="hp-cheer">{cheer(todays)}</p>}
      {data && !active.length && (
        <section className="section hp-empty">
          <p className="muted">Small things, done most days, add up. Start with one, like a walk or a glass of water.</p>
          <Link className="btn primary" to="/settings/habits?new=1">
            <Icon name="plus" size={16} /> Add a habit
          </Link>
        </section>
      )}
      <ul className="hp-list">
        {active.map((h) => (
          <HabitCard key={h.id} h={h} date={d} onLog={(v) => log(h, v)} onOpen={() => setOpen(h)} />
        ))}
      </ul>
      {shown && <HabitSummary h={shown} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** One habit: tap the circle to do it; the name opens its summary. */
function HabitCard({ h, date, onLog, onOpen }: { h: Habit; date: string; onLog: (value: number) => unknown; onOpen: () => void }) {
  const areas = useAreas();
  const [pop, setPop] = useState(0);
  const met = h.today >= h.target;
  const color = h.area ? areas.color(h.area) : 'var(--accent)';
  const { current, best } = h.streak;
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
  const label = h.kind === 'check' ? `${h.name}: ${met ? 'done today. Tap to undo.' : 'not yet. Tap when done.'}` : `${h.name}: ${countLabel(h)}. Add one.`;
  return (
    <li className={`hp-card${met ? ' met' : ''}`} style={{ '--hb': color } as CSSProperties}>
      <div className="hp-top">
        <button type="button" className="hp-mark" onClick={tap} aria-pressed={h.kind === 'check' ? met : undefined} aria-label={label}>
          <span key={pop} className={`hb-mark${pop ? ' pop' : ''}`} aria-hidden="true">
            {h.kind === 'check' ? <CheckMark done={met} /> : <Ring value={h.today} target={h.target} />}
          </span>
        </button>
        <button type="button" className="hp-name" onClick={onOpen} aria-label={`${h.name}: see how it's gone`}>
          <span className="hp-title">{h.name}</span>
          {h.kind === 'count' && <span className="hp-sub">{countLabel(h)}</span>}
        </button>
        {current >= 1 ? (
          <span className={`hp-streak${met ? ' hot' : ''}`} title={`${days(current)} in a row`}>
            <Icon name="flame" size={14} /> {days(current)}
          </span>
        ) : best >= 2 ? (
          <span className="hp-streak quiet">Best: {best}</span>
        ) : null}
        {h.kind === 'count' && h.today > 0 && (
          <button type="button" className="hb-step" onClick={() => void onLog(h.today - 1)} aria-label={`Take one away from ${h.name}`}>
            <Icon name="minus" size={14} stroke={2.25} />
          </button>
        )}
      </div>
      <WeekRow h={h} date={date} />
    </li>
  );
}

/**
 * This week, Sunday to Saturday like the calendar: a filled dot for a day done, an empty one for a scheduled day
 * not done (or not yet), and a faint dashed one for a day the habit doesn't happen.
 */
function WeekRow({ h, date }: { h: Habit; date: string }) {
  const start = shift(date, -weekdayOf(date));
  const value = new Map(h.week.map((w) => [w.date, w.value]));
  value.set(date, h.today);
  const bits = h.days || 127;
  return (
    <ol className="hp-week" aria-label="This week">
      {LETTERS.map((letter, i) => {
        const day = shift(start, i);
        const scheduled = (bits & (1 << i)) !== 0;
        const done = (value.get(day) ?? 0) >= h.target;
        const state = done ? 'done' : !scheduled ? 'off' : day > date ? 'ahead' : 'open';
        const words = done ? 'done' : !scheduled ? 'not scheduled' : day > date ? 'coming up' : day === date ? 'not yet' : 'missed';
        return (
          <li key={day} className={`hp-day ${state}${day === date ? ' today' : ''}`} aria-label={`${DAY_NAMES[i]}: ${words}`}>
            <i aria-hidden="true" />
            <span aria-hidden="true">{letter}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** How a habit has gone, in plain numbers, plus the last six months as bars. */
function HabitSummary({ h, onClose }: { h: Habit; onClose: () => void }) {
  const areas = useAreas();
  const color = h.area ? areas.color(h.area) : 'var(--accent)';
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const s = h.summary;
  const month = s?.month;
  const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
  return toBody(
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <div className="hp-sheet" role="dialog" aria-modal="true" aria-labelledby="hp-sheet-title" style={{ '--hb': color } as CSSProperties}>
        <div className="hp-sheet-head">
          <h2 id="hp-sheet-title" className="h2">
            {h.name}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" autoFocus>
            <Icon name="x" size={18} />
          </button>
        </div>
        {h.note && <p className="small muted hp-note">{h.note}</p>}
        <dl className="hp-stats">
          <div>
            <dt>Current streak</dt>
            <dd>{days(h.streak.current)}</dd>
          </div>
          <div>
            <dt>Best streak</dt>
            <dd>{days(h.streak.best)}</dd>
          </div>
          <div>
            <dt>This month</dt>
            <dd>{month && month.scheduled ? `${month.done} of ${days(month.scheduled)}` : 'Just getting started'}</dd>
          </div>
          <div>
            <dt>All time</dt>
            <dd>{days(s?.allTime ?? 0)}</dd>
          </div>
        </dl>
        {s && (
          <figure className="hp-bars" aria-label="The last six months">
            {s.months.map((m) => {
              const share = m.scheduled ? m.done / m.scheduled : 0;
              return (
                <div key={m.month} className="hp-bar" title={m.scheduled ? `${monthName(m.month)}: ${m.done} of ${days(m.scheduled)}` : `${monthName(m.month)}: not started yet`}>
                  <span className="hp-bar-track">
                    <i style={{ height: `${Math.round(share * 100)}%` }} className={m.scheduled ? '' : 'none'} />
                  </span>
                  <span className="hp-bar-label">{monthName(m.month)}</span>
                </div>
              );
            })}
          </figure>
        )}
        <Link to="/settings/habits" className="small hp-edit" onClick={onClose}>
          Edit this habit in Settings
        </Link>
      </div>
    </>
  );
}
