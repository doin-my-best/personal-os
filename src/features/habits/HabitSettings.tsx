import { type CSSProperties, useState } from 'react';
import { type Habit, today, useAct, useApi, useRemove } from '../../api';
import { useAreas } from '../../areas';
import { Icon } from '../../components/Icon';
import { useUI } from '../../ui';
import { Link } from 'react-router-dom';
import { HistoryGrid, monthRate } from './HistoryGrid';
import './habits.css';

const EVERY_DAY = 127;
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_ONLY = 0b0111110;
const WEEKENDS = 0b1000001;

/** "Every day", "Weekdays", "Weekends", or "Mon, Wed, Fri". */
export function daysLabel(days: number) {
  const d = days || EVERY_DAY;
  if (d === EVERY_DAY) return 'Every day';
  if (d === WEEKDAYS_ONLY) return 'Weekdays';
  if (d === WEEKENDS) return 'Weekends';
  return WEEKDAY_NAMES.filter((_, i) => d & (1 << i))
    .map((n) => n.slice(0, 3))
    .join(', ');
}

/** Days of history the Habits page shows: 16 weeks. */
export const HISTORY = 112;

/** Settings → Habits: everything lives on the Habits page now, so this points there. */
export function HabitsSection() {
  return (
    <section className="section">
      <p className="small muted">Your habits, their history, and their settings all live on the Habits page.</p>
      <Link className="btn" to="/habits">
        <Icon name="flame" size={16} /> Open Habits
      </Link>
    </section>
  );
}

/** The Habits page's list of habits: each with its history and streaks, editable in place. Plus add and archived. */
export function HabitManager() {
  const { data } = useApi<Habit[]>(`/api/habits?date=${today()}&history=${HISTORY}`, ['habits-settings']);
  const act = useAct();
  const ui = useUI();
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const active = (data ?? []).filter((h) => !h.archived);
  const hidden = (data ?? []).filter((h) => h.archived);

  const run = async (v: Parameters<typeof act>[0]) => {
    try {
      return await act(v);
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  const move = (i: number, by: number) => {
    const ids = active.map((h) => h.id);
    const [m] = ids.splice(i, 1);
    ids.splice(i + by, 0, m);
    void run({ path: '/api/habits/reorder', body: { ids: [...ids, ...hidden.map((h) => h.id)] } });
  };
  const add = async () => {
    const n = name.trim();
    if (!n) return;
    const made = (await run({ path: '/api/habits', body: { name: n, sort: active.length } })) as Habit | undefined;
    if (made) {
      setName('');
      setOpen(made.id);
    }
  };

  return (
    <>
      <section className="section">
        <h2 className="h2">Your habits</h2>
        {data && !active.length && <p className="muted">No habits yet. Add one below, like drinking water or a walk.</p>}
        <ul className="hs-list">
          {active.map((h, i) => (
            <HabitItem
              key={h.id}
              h={h}
              open={open === h.id}
              onToggle={() => setOpen((o) => (o === h.id ? null : h.id))}
              first={i === 0}
              last={i === active.length - 1}
              onMove={(by) => move(i, by)}
              onPatch={(body) => run({ path: `/api/habits/${h.id}`, method: 'PATCH', body })}
            />
          ))}
        </ul>
      </section>

      <section className="section">
        <h2 className="h2">Add a habit</h2>
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input className="input" style={{ flex: '1 1 200px' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like Stretch" aria-label="New habit name" maxLength={60} />
          <button className="btn primary" disabled={!name.trim()}>
            <Icon name="plus" size={16} /> Add
          </button>
        </form>
      </section>

      {hidden.length > 0 && (
        <section className="section">
          <button className="h2" onClick={() => setShowHidden((x) => !x)} aria-expanded={showHidden}>
            Archived <span className="count">{hidden.length}</span>
            <Icon name="chevron" size={14} className={showHidden ? 'rot' : ''} />
          </button>
          {showHidden && <HiddenList habits={hidden} onRestore={(h) => run({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { archived: false, sort: active.length } })} />}
        </section>
      )}
    </>
  );
}

function HiddenList({ habits, onRestore }: { habits: Habit[]; onRestore: (h: Habit) => unknown }) {
  const remove = useRemove();
  const ui = useUI();
  return (
    <ul className="rows">
      {habits.map((h) => (
        <li key={h.id} className="row">
          <span className="grow">{h.name}</span>
          {h.streak.best > 0 && <span className="small faint">Best {h.streak.best} days</span>}
          <button type="button" className="btn ghost sm" onClick={() => void onRestore(h)}>
            Restore
          </button>
          <button
            type="button"
            className="btn ghost sm danger"
            onClick={() => remove(`/api/habits/${h.id}`, h.id, `Deleted ${h.name}`).catch(() => ui.toast(`Couldn't delete ${h.name}. Try again.`))}
          >
            Delete
          </button>
        </li>
      ))}
    </ul>
  );
}

function HabitItem({
  h,
  open,
  onToggle,
  first,
  last,
  onMove,
  onPatch,
}: {
  h: Habit;
  open: boolean;
  onToggle: () => void;
  first: boolean;
  last: boolean;
  onMove: (by: number) => void;
  onPatch: (body: Partial<Habit>) => unknown;
}) {
  const areas = useAreas();
  const remove = useRemove();
  const ui = useUI();
  const color = h.area ? areas.color(h.area) : undefined;
  const days = h.days || EVERY_DAY;
  const { current, best } = h.streak;
  const kindLabel = h.kind === 'check' ? 'Once a day' : `${h.target}${h.unit ? ` ${h.unit}` : ''} a day`;

  const text = (field: 'name' | 'unit' | 'note', v: string, max: number) => {
    const t = v.trim().slice(0, max);
    if (field === 'name' && !t) return;
    if (t !== h[field]) void onPatch({ [field]: t });
  };
  const toggleDay = (i: number) => {
    const next = days ^ (1 << i);
    if (next) void onPatch({ days: next });
  };

  return (
    <li className="hs-item" style={color ? ({ '--hb': color } as CSSProperties) : undefined}>
      <div className="hs-top">
        <span className="hs-dot" aria-hidden="true" />
        <input
          key={h.name}
          className="input bare hs-name"
          defaultValue={h.name}
          aria-label={`Name of ${h.name}`}
          maxLength={60}
          onBlur={(e) => text('name', e.target.value, 60)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = h.name;
              e.currentTarget.blur();
            }
          }}
        />
        <button type="button" className="icon-btn" aria-label={`Move ${h.name} up`} style={{ visibility: first ? 'hidden' : undefined }} onClick={() => onMove(-1)}>
          <Icon name="chevron" size={16} className="up" />
        </button>
        <button type="button" className="icon-btn" aria-label={`Move ${h.name} down`} style={{ visibility: last ? 'hidden' : undefined }} onClick={() => onMove(1)}>
          <Icon name="chevron" size={16} className="rot" />
        </button>
        <button type="button" className="icon-btn" aria-label={open ? `Close ${h.name} settings` : `Edit ${h.name}`} aria-expanded={open} onClick={onToggle}>
          <Icon name={open ? 'x' : 'edit'} size={16} />
        </button>
      </div>
      <p className="hs-summary">
        {kindLabel} · {daysLabel(days)}
        {!h.history && current >= 2 && (
          <>
            {' · '}
            <span className="hot">{current}-day streak</span>
          </>
        )}
        {!h.history && best >= 2 && ` · Best ${best}`}
        {h.note && ` · ${h.note}`}
      </p>
      {h.history && (
        <div className="hs-history">
          <HistoryGrid h={h} />
          <dl className="hs-stats">
            <div>
              <dt>Streak</dt>
              <dd>{current === 1 ? '1 day' : `${current} days`}</dd>
            </div>
            <div>
              <dt>Best</dt>
              <dd>{best === 1 ? '1 day' : `${best} days`}</dd>
            </div>
            <div>
              <dt>This month</dt>
              <dd>{monthRate(h)}</dd>
            </div>
          </dl>
        </div>
      )}

      {open && (
        <div className="hs-body">
          <div className="hs-field">
            <span className="label">How it's tracked</span>
            <div className="seg" role="radiogroup" aria-label="How it's tracked">
              <button type="button" role="radio" aria-checked={h.kind === 'check'} className={h.kind === 'check' ? 'on' : ''} onClick={() => onPatch({ kind: 'check', target: 1 })}>
                Once a day
              </button>
              <button type="button" role="radio" aria-checked={h.kind === 'count'} className={h.kind === 'count' ? 'on' : ''} onClick={() => onPatch({ kind: 'count', target: Math.max(2, h.target) })}>
                Count
              </button>
            </div>
          </div>

          {h.kind === 'count' && (
            <div className="hs-field">
              <span className="label">Daily goal</span>
              <div className="hs-inline">
                <input
                  key={`t${h.target}`}
                  className="input hs-num"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  defaultValue={h.target}
                  aria-label="Daily goal"
                  onBlur={(e) => {
                    const n = Math.min(100, Math.max(1, Math.round(Number(e.target.value) || 1)));
                    if (n !== h.target) void onPatch({ target: n });
                  }}
                />
                <input key={`u${h.unit}`} className="input hs-unit" defaultValue={h.unit} placeholder="glasses, pages…" aria-label="What you're counting" maxLength={24} onBlur={(e) => text('unit', e.target.value, 24)} />
              </div>
            </div>
          )}

          <div className="hs-field">
            <span className="label">Which days</span>
            <div className="hs-days" role="group" aria-label="Which days">
              {WEEKDAYS.map((d, i) => (
                <button key={WEEKDAY_NAMES[i]} type="button" className={`hs-day${days & (1 << i) ? ' on' : ''}`} aria-pressed={!!(days & (1 << i))} aria-label={WEEKDAY_NAMES[i]} onClick={() => toggleDay(i)}>
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="hs-field">
            <span className="label">Area color (optional)</span>
            <div className="hs-areas">
              <button type="button" className={`hs-area${!h.area ? ' on' : ''}`} onClick={() => onPatch({ area: null })}>
                <i /> None
              </button>
              {areas.areas.map((a) => (
                <button key={a.id} type="button" className={`hs-area${h.area === a.id ? ' on' : ''}`} style={{ '--c': a.color } as CSSProperties} onClick={() => onPatch({ area: a.id })}>
                  <i /> {a.name}
                </button>
              ))}
            </div>
          </div>

          <div className="hs-field">
            <span className="label">Note (optional)</span>
            <input key={`n${h.note}`} className="input" defaultValue={h.note} placeholder="A reminder of why, like Sleep better" aria-label="Note" maxLength={280} onBlur={(e) => text('note', e.target.value, 280)} />
          </div>

          <div className="hs-actions">
            <button type="button" className="btn ghost sm" onClick={() => onPatch({ archived: true })}>
              Archive
            </button>
            <button
              type="button"
              className="btn ghost sm danger"
              onClick={() => remove(`/api/habits/${h.id}`, h.id, `Deleted ${h.name}`).catch(() => ui.toast(`Couldn't delete ${h.name}. Try again.`))}
            >
              <Icon name="trash" size={14} /> Delete
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
