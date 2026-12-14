import { type CSSProperties, type ChangeEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { growFrom, pressedOrigin, stillMotion } from '../lib/grow';
import { useFeatures } from '../features/registry';
import { rhythm } from '../lib/repeat';
import { Link, useNavigate } from 'react-router-dom';
import {
  type Status,
  type TaskDetailData,
  type TaskItem,
  addDays,
  dateFormat,
  fmtDay,
  friendlyDate,
  nextWeekday,
  today,
  useAct,
  useRemove,
  useApi,
} from '../api';
import { useAreas } from '../areas';
import { useDismiss, useUI } from '../ui';
import { TimeInput } from './TimeInput';
import { Icon } from './Icon';
import { PageHeader } from './PageHeader';
import { AddTask, ItemList } from './Items';
import { ParentPicker } from './ParentPicker';
import { NoteEditor } from './NoteEditor';

/**
 * A date box that reads in your date format (Settings › Dates and times). The phone's own date picker sits on
 * top, invisible, so a tap opens it, and the box never grows wider than its half of the row.
 */
function DateInput({
  value,
  onChange,
  label,
  disabled,
  min,
  max,
}: {
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  label: string;
  disabled?: boolean;
  min?: string;
  max?: string;
}) {
  return (
    <label className={`input date-input${disabled ? ' disabled' : ''}${value ? '' : ' empty'}`}>
      {/* The weekday helps with "Dec 18"; the numeric formats are long enough on their own. */}
      <span>{value ? fmtDay(value, { weekday: dateFormat() === 'short' }) : disabled ? 'Off' : 'Pick a day'}</span>
      <Icon name="calendar" size={15} />
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={onChange}
        aria-label={label}
        // The real date box sits invisible on top. A phone opens its picker on a tap, but on a computer a click
        // only lands in the hidden month field, so ask for the calendar outright.
        onClick={(e) => {
          try {
            e.currentTarget.showPicker?.();
          } catch {
            /* this browser opens it on its own, or can't from here */
          }
        }}
      />
    </label>
  );
}

/** Quick picks for the due date, under the boxes. */
function QuickDue({ value, onChange }: { value: string | null; onChange: (d: string) => void }) {
  const t = today();
  const opts: [string, string][] = [
    ['Today', t],
    ['Tomorrow', addDays(t, 1)],
    ['Next week', nextWeekday(t, 1)],
  ];
  return (
    <div className="quick-due" role="group" aria-label="Quick due dates">
      {opts.map(([label, d]) => (
        <button key={label} type="button" className={`quick-due-btn${value === d ? ' on' : ''}`} aria-pressed={value === d} onClick={() => onChange(d)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export const REPEATS: [string, string][] = [
  ['', 'Doesn’t repeat'],
  ['daily', 'Every day'],
  ['weekdays', 'Weekdays'],
  ['weekly', 'Every week'],
  ['every:2:weeks', 'Every 2 weeks'],
  ['monthly', 'Every month'],
  ['yearly', 'Every year'],
];

export function DateButtons({ value, onChange, allowClear = true }: { value: string | null; onChange: (d: string | null) => void; allowClear?: boolean }) {
  const t = today();
  const opts: [string, string][] = [
    ['Today', t],
    ['Tomorrow', addDays(t, 1)],
    ['Next week', nextWeekday(t, 1)],
  ];
  return (
    <div className="field-row">
      {opts.map(([label, d]) => (
        <button key={label} type="button" className={`btn sm${value === d ? ' primary' : ''}`} onClick={() => onChange(value === d ? null : d)}>
          {label}
        </button>
      ))}
      <label className={`btn sm${value && !opts.some(([, d]) => d === value) ? ' primary' : ''}`} style={{ position: 'relative' }}>
        {value && !opts.some(([, d]) => d === value) ? friendlyDate(value) : 'Pick a date'}
        <input
          type="date"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || null)}
          style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
          aria-label="Pick a date"
        />
      </label>
      {allowClear && value && (
        <button type="button" className="btn sm ghost" onClick={() => onChange(null)}>
          No date
        </button>
      )}
    </div>
  );
}

export function TaskDetail({ id, initial, onClose, asPage }: { id: string; initial?: TaskItem; onClose?: () => void; asPage?: boolean }) {
  const act = useAct();
  const remove = useRemove();
  const areas = useAreas();
  const ui = useUI();
  const nav = useNavigate();
  const startsOn = useFeatures().on('startdates');
  // The Start switch: on when there's a start date, or while you're picking one.
  const [startOn, setStartOn] = useState(false);
  const [pendingStart, setPendingStart] = useState<string | null>(null);
  const { data } = useApi<TaskDetailData>(`/api/tasks/${id}`, ['task', id]);
  const [local, setLocal] = useState<Partial<TaskItem>>({});
  const base = data?.task ?? (initial?.title !== undefined ? initial : undefined);
  const t = base ? ({ ...base, ...local } as TaskItem) : null;
  const [title, setTitle] = useState(base?.title ?? '');

  useEffect(() => setLocal({}), [data]);
  useEffect(() => setTitle(base?.title ?? ''), [base?.title]);

  if (!t) return null;
  if (t.startDate && !startOn) setStartOn(true);
  const isSub = !!t.parentId;
  const subs = data?.subtasks ?? [];
  const canNest = !isSub && subs.length === 0;

  const save = async (body: Partial<TaskItem>) => {
    setLocal((x) => ({ ...x, ...body }));
    try {
      const r = await act({ path: `/api/tasks/${t.id}`, method: 'PATCH', body });
      if (r.rolledTo) ui.toast(`Done. Next one ${friendlyDate(r.rolledTo).toLowerCase()}.`);
    } catch (e) {
      setLocal({});
      ui.toast((e as Error).message);
    }
  };

  const setDue = (d: string | null) => {
    if (!d) return save({ dueDate: null, dueTime: null, startDate: null });
    // A start that was waiting for a later due date gets saved with it.
    if (pendingStart && d >= pendingStart) {
      setPendingStart(null);
      return save({ dueDate: d, startDate: pendingStart });
    }
    // Moving the due date to before the start: the start goes, and you hear about it.
    if (t.startDate && d < t.startDate) {
      ui.toast('Start date cleared, since it was after the new due date.');
      return save({ dueDate: d, startDate: null });
    }
    save({ dueDate: d });
  };

  const fields = (
    <>
      <div className="field">
        <span className="label">When</span>
        {/* Two boxes: an optional start (off unless you switch it on) and the due date. */}
        <div className="date-pair">
          {startsOn && (
            <div className={`date-box${startOn ? '' : ' off'}`}>
              <div className="date-box-head">
                <span>Start</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={startOn}
                  aria-label="Start working on it early"
                  className={`switch sm${startOn ? ' on' : ''}`}
                  onClick={() => {
                    if (startOn) {
                      setStartOn(false);
                      setPendingStart(null);
                      if (t.startDate) save({ startDate: null });
                      return;
                    }
                    // Switching it on never moves the due date. It starts today: saved now when it's due today or
                    // later, or held until you pick a due date. Past due, the box opens for you to pick a day.
                    setStartOn(true);
                    if (t.dueDate && t.dueDate >= today()) save({ startDate: today() });
                    else if (!t.dueDate) setPendingStart(today());
                  }}
                >
                  <span />
                </button>
              </div>
              <DateInput
                disabled={!startOn}
                value={t.startDate ?? pendingStart ?? ''}
                max={t.dueDate ?? undefined}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  // A start after the due date isn't kept. The same day, or any earlier day, is fine.
                  if (t.dueDate && v > t.dueDate) {
                    ui.toast(`Pick a start on or before the due date, ${friendlyDate(t.dueDate).toLowerCase()}.`);
                    e.target.value = t.startDate ?? '';
                    return;
                  }
                  // With a due date it saves now; without one it waits here until you pick one.
                  if (t.dueDate) {
                    setPendingStart(null);
                    save({ startDate: v });
                  } else setPendingStart(v);
                }}
                label="Start date"
              />
            </div>
          )}
          <div className="date-box">
            <div className="date-box-head">
              <span>Due</span>
              {t.dueDate && (
                <button type="button" className="link-btn small muted" onClick={() => save({ dueDate: null, dueTime: null, startDate: null })}>
                  Clear
                </button>
              )}
            </div>
            <DateInput value={t.dueDate ?? ''} onChange={(e) => setDue(e.target.value || null)} label="Due date" />
            {/* Quick picks live right under the due box, so it's clear which date they set. */}
            <QuickDue value={t.dueDate} onChange={setDue} />
          </div>
        </div>
        {t.startDate ? (
          <span className="small muted">On Today from {t.startDate === today() ? 'today' : friendlyDate(t.startDate)} until it’s due.</span>
        ) : startOn && t.dueDate && t.dueDate < today() ? (
          <span className="small muted">It’s past due, so it’s on Today already. Pick a start if you’d like to note when you began.</span>
        ) : startOn && pendingStart && !t.dueDate ? (
          <span className="small muted">Starts {pendingStart === today() ? 'today' : friendlyDate(pendingStart)} once you pick a due date.</span>
        ) : startOn ? (
          <span className="small muted">Pick a start on or before the due date, and it’ll show on Today from then until it’s due.</span>
        ) : null}
        {/* An optional time, once there's a day. */}
        {t.dueDate && <TimeField value={t.dueTime ?? null} onChange={(dueTime) => save({ dueTime })} />}
      </div>

      {!isSub && (
        <div className="field">
          <span className="label">Area</span>
          <div className="chip-row wrap" role="group" aria-label="Area">
            {areas.areas.map((a) => (
              <button
                key={a.id}
                type="button"
                className={`pill area-pill${t.area === a.id ? ' on' : ''}`}
                style={{ '--area': a.color } as CSSProperties}
                aria-pressed={t.area === a.id}
                onClick={() => save({ area: t.area === a.id ? null : a.id })}
              >
                <Icon name={areas.icon(a.id)} size={14} /> {a.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {(canNest || isSub) && (
        <div className="field">
          <span className="label">Parent task</span>
          <ParentPicker taskId={t.id} value={t.parentId ?? null} onChange={(parentId) => save({ parentId })} />
        </div>
      )}

      <div className="field-row">
        <div className="field" style={{ flex: '1 1 180px' }}>
          <label htmlFor={`rep-${t.id}`}>Repeat</label>
          <select id={`rep-${t.id}`} className="select" value={t.recurrence ?? ''} onChange={(e) => save({ recurrence: e.target.value || null })}>
            {/* A rule set some other way (like Mon and Thu) still shows as itself. */}
            {t.recurrence && !REPEATS.some(([v]) => v === t.recurrence) && <option value={t.recurrence}>{rhythm(t.recurrence).label}</option>}
            {REPEATS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className={`btn${t.flagged ? ' primary' : ''}`}
          style={{ alignSelf: 'flex-end' }}
          onClick={() => save({ flagged: !t.flagged })}
          aria-pressed={t.flagged}
        >
          <Icon name="flag" size={16} /> Priority
        </button>
      </div>

      <div className="field">
        <span className="label">Notes</span>
        <div className="card" style={{ padding: '10px 12px' }}>
          <NoteEditor key={t.id} value={t.body} onSave={(body) => save({ body })} foldKey={`task:${t.id}`} placeholder="Add notes" minHeight={90} area={t.area ?? null} />
        </div>
      </div>

      {!isSub && (
        <div className="field">
          <span className="label">
            Steps {subs.length > 0 && <span className="faint">{subs.filter((s) => s.status === 'done').length}/{subs.length}</span>}
          </span>
          <ItemList items={subs} showParent={false} showArea={false} reorderable />
          <AddTask defaults={{ parentId: t.id }} placeholder="Add a step" />
        </div>
      )}

      {!isSub && (
        <div className="field">
          <span className="label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Linked notes
            <span style={{ flex: 1 }} />
            <button className="btn ghost sm" onClick={() => nav(`/notes/new?taskId=${t.id}`)}>
              <Icon name="plus" size={14} /> Note
            </button>
            <button className="btn ghost sm" onClick={() => nav(`/notes/new?kind=meeting&taskId=${t.id}`)}>
              <Icon name="plus" size={14} /> Meeting
            </button>
          </span>
          {data && !data.notes.length && <p className="empty" style={{ padding: '4px 2px' }}>Nothing linked yet.</p>}
          <ul className="rows">
            {(data?.notes ?? []).map((n) => (
              <li key={n.id}>
                <Link to={`/notes/${n.id}`} className="row" onClick={onClose}>
                  <Icon name={n.kind === 'meeting' ? 'calendar' : 'notes'} size={16} />
                  <span className="row-title">{n.title || n.date || 'Untitled'}</span>
                  {n.date && <span className="small muted">{friendlyDate(n.date)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="field-row" style={{ marginTop: 'auto', justifyContent: 'space-between', paddingTop: 8 }}>
        <button
          className="btn primary"
          onClick={async () => {
            await save({ status: t.status === 'done' ? 'open' : 'done' });
            if (t.status !== 'done' && !t.recurrence) onClose?.();
          }}
        >
          <Icon name="check" size={16} /> {t.status === 'done' ? 'Reopen' : 'Mark done'}
        </button>
        <button
          className="btn ghost danger"
          onClick={async () => {
            if (onClose) onClose();
            else nav(-1);
            remove(`/api/tasks/${t.id}`, t.id, subs.length ? `Deleted with ${subs.length} step${subs.length === 1 ? '' : 's'}` : 'Task deleted').catch(() =>
              ui.toast("Couldn't delete that task. Try again."),
            );
          }}
        >
          <Icon name="trash" size={16} /> Delete
        </button>
      </div>
    </>
  );

  const chip = isSub ? (
    <button className="chip" onClick={() => ui.openItem({ id: t.parentId! } as TaskItem)}>
      <Icon name="corner" size={11} stroke={2} /> Part of {t.parentTitle}
    </button>
  ) : null;

  if (asPage) {
    return (
      <div className="detail">
        <PageHeader
          back={t.area ? { to: `/tasks/${t.area}`, label: areas.name(t.area) } : { to: '/tasks', label: 'Tasks' }}
          title={
            <TitleField value={title} onChange={setTitle} onCommit={() => title.trim() && title !== t.title && save({ title: title.trim() })} />
          }
        />
        {chip && <div className="detail-top">{chip}</div>}
        {fields}
      </div>
    );
  }

  return (
    <div className="detail">
      <div className="detail-top">
        {chip ?? <span />}
        <span style={{ flex: 1 }} />
        <Link to={`/t/${t.id}`} className="icon-btn" aria-label="Open as page" onClick={onClose}>
          <Icon name="expand" size={16} />
        </Link>
        {onClose && (
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        )}
      </div>

      <TitleField value={title} onChange={setTitle} onCommit={() => title.trim() && title !== t.title && save({ title: title.trim() })} />

      {fields}
    </div>
  );
}

/** Longest a task name can be: plenty for a real task, short enough to stay a name. */
export const TITLE_MAX = 200;

/**
 * A task's name, wrapping onto as many lines as it needs (never cut off), up to TITLE_MAX characters.
 * Enter saves; there are no line breaks in a name.
 */
function TitleField({ value, onChange, onCommit }: { value: string; onChange: (v: string) => void; onCommit: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  // Re-fit when the width settles (the sheet sliding in, fonts arriving, the window resizing).
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) {
        w = el.clientWidth;
        fit();
      }
    });
    ro.observe(el);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, []);
  const near = value.length >= TITLE_MAX - 20;
  return (
    <>
      <textarea
        ref={ref}
        className="title-input detail-title"
        rows={1}
        value={value}
        maxLength={TITLE_MAX}
        aria-label="Title"
        onChange={(e) => onChange(e.target.value.replace(/\n/g, ''))}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
      />
      {near && (
        <span className="small faint title-count">
          {value.length} of {TITLE_MAX}
        </span>
      )}
    </>
  );
}

/** A task's optional time: a quiet "Add a time" until one is set, then the time with a way to clear it. */
function TimeField({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  if (!value && !editing)
    return (
      <button type="button" className="btn ghost task-time-add" onClick={() => setEditing(true)}>
        <Icon name="clock" size={15} /> Add a time
      </button>
    );
  return (
    <div className="task-time">
      <Icon name="clock" size={15} />
      <TimeInput value={value ?? ''} aria-label="Time" autoFocus={!value} onChange={(v) => onChange(v || null)} />
      <button
        type="button"
        className="btn ghost icon"
        aria-label="Remove the time"
        onClick={() => {
          setEditing(false);
          if (value) onChange(null);
        }}
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

export function TaskDrawer({ task, onClose }: { task: TaskItem; onClose: () => void }) {
  // The task grows out of the row you tapped, and folds back into it when it closes.
  const drawer = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const closing = useRef(false);
  useLayoutEffect(() => {
    const from = pressedOrigin();
    const el = drawer.current;
    if (!from || !el || stillMotion()) return;
    origin.current = from;
    el.style.animation = 'none';
    growFrom(el, from, { radius: drawerRadius() });
  }, []);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const from = origin.current;
    const el = drawer.current;
    if (!from || !el || !from.isConnected || stillMotion()) return onClose();
    overlay.current?.animate([{ backgroundColor: 'transparent' }], { duration: 300, fill: 'forwards' });
    growFrom(el, from, { back: true, radius: drawerRadius() }).finished.then(onClose, onClose);
  }, [onClose]);
  useDismiss(true, close);
  return (
    <div className="overlay" ref={overlay} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="drawer" ref={drawer} role="dialog" aria-label="Task">
        <TaskDetail key={task.id} id={task.id} initial={task} onClose={close} />
      </div>
    </div>
  );
}

/** The sheet's own corners: rounded on top on a phone, square at the side on a wider screen. */
const drawerRadius = () => (window.matchMedia('(max-width: 819px)').matches ? '18px 18px 0 0' : '0px');
