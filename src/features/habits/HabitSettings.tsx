import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { type Habit, today, useAct, useApi, useRemove, newId } from '../../api';
import { useAreas } from '../../areas';
import { Icon } from '../../components/Icon';
import { SortableList } from '../../components/SortableList';
import { useUI } from '../../ui';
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

/**
 * Settings → Habits: where habits are managed. Drag to reorder, add a new one, and tap a habit to edit its name,
 * how it's tracked, its days, area, and note, or to archive or delete it. Doing them lives on the Habits page.
 */
export function HabitsSection() {
  const { data } = useApi<Habit[]>(`/api/habits?date=${today()}`, ['habits-settings']);
  const act = useAct();
  const ui = useUI();
  const [params, setParams] = useSearchParams();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [open, setOpen] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = (data ?? []).filter((h) => !h.archived);
  const hidden = (data ?? []).filter((h) => h.archived);

  useEffect(() => {
    if (params.get('new') !== '1') return;
    setAdding(true);
    params.delete('new');
    setParams(params, { replace: true });
  }, [params, setParams]);
  useEffect(() => {
    if (adding) input.current?.focus();
  }, [adding]);

  const run = async (v: Parameters<typeof act>[0]) => {
    try {
      return await act(v);
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  const reorder = (next: Habit[]) => void run({ path: '/api/habits/reorder', body: { ids: [...next, ...hidden].map((h) => h.id) } });
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const id = newId();
    setName('');
    setAdding(false);
    setOpen(id);
    void run({ path: '/api/habits', body: { id, name: n, sort: active.length } });
  };
  const archive = (h: Habit) => {
    void run({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { archived: true } });
    ui.toast(`Archived ${h.name}`, { label: 'Undo', run: () => void run({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { archived: false } }) });
  };

  return (
    <>
      <section className="section">
        <p className="small muted">
          Add, edit, and order your habits here. Checking them off and seeing how they've gone lives on the <Link to="/habits">Habits page</Link>.
        </p>
        {data && !active.length && !adding && <p className="muted">No habits yet. Start with one, like a walk or a glass of water.</p>}
        {active.length > 0 && (
          <SortableList
            items={active}
            keyOf={(h) => h.id}
            labelOf={(h) => h.name}
            onReorder={reorder}
            className="rows hs-list"
            itemClassName={(h) => `row hs-item${open === h.id ? ' open' : ''}`}
            render={(h, grip) => (
              <HabitItem
                h={h}
                grip={grip}
                open={open === h.id}
                onToggle={() => setOpen((o) => (o === h.id ? null : h.id))}
                onPatch={(body) => run({ path: `/api/habits/${h.id}`, method: 'PATCH', body })}
                onArchive={() => archive(h)}
              />
            )}
          />
        )}
        {adding ? (
          <form
            className="field-row hs-new"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input
              ref={input}
              className="input"
              style={{ flex: '1 1 200px' }}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && (setAdding(false), setName(''))}
              placeholder="Name, like Stretch"
              aria-label="New habit name"
              maxLength={60}
            />
            <button className="btn primary" disabled={!name.trim()}>
              Add
            </button>
            <button type="button" className="btn ghost" onClick={() => (setAdding(false), setName(''))}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className="btn hs-add" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> New habit
          </button>
        )}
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
  grip,
  open,
  onToggle,
  onPatch,
  onArchive,
}: {
  h: Habit;
  grip: ReactNode;
  open: boolean;
  onToggle: () => void;
  onPatch: (body: Partial<Habit>) => unknown;
  onArchive: () => void;
}) {
  const areas = useAreas();
  const remove = useRemove();
  const ui = useUI();
  const color = h.area ? areas.color(h.area) : undefined;
  const days = h.days || EVERY_DAY;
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
    <div className="hs-wrap" style={color ? ({ '--hb': color } as CSSProperties) : undefined}>
      <div className="hs-top">
        {grip}
        <span className="hs-dot" aria-hidden="true" />
        <button type="button" className="hs-open" onClick={onToggle} aria-expanded={open} aria-label={open ? `Close ${h.name}` : `Edit ${h.name}`}>
          <span className="hs-title">{h.name}</span>
          <span className="hs-summary">
            {daysLabel(days)} · {kindLabel}
          </span>
        </button>
        <Icon name="chevron" size={14} className={`faint hs-chev${open ? ' rot' : ''}`} />
      </div>

      {open && (
        <div className="hs-body">
          <div className="hs-field">
            <span className="label">Name</span>
            <input
              key={h.name}
              className="input"
              defaultValue={h.name}
              aria-label="Name"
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
          </div>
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
            <button type="button" className="btn ghost sm" onClick={onArchive}>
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
    </div>
  );
}
