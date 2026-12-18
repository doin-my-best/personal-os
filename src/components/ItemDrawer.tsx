import { toBody } from '../lib/toBody';
import { type CSSProperties, type ChangeEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { growFrom, pressedOrigin, stillMotion } from '../lib/grow';
import { useFeatures } from '../features/registry';
import { rhythm } from '../lib/repeat';
import { type TaskStatus, statusOf } from '../lib/taskOptions';
import { useTaskOptions } from '../settings';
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
import { useDismiss, useIsMobile, useUI } from '../ui';
import { TimeInput } from './TimeInput';
import { Icon, type IconName } from './Icon';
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
  const opts = useTaskOptions();
  // The Start switch: on when there's a start date, or while you're picking one.
  const [startOn, setStartOn] = useState(false);
  const mobile = useIsMobile();
  const [more, setMore] = useState(false);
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

  // The hint under the dates: what Start does, in plain words, only when it has something to say.
  const startHint = t.startDate
    ? `On Today from ${t.startDate === today() ? 'today' : friendlyDate(t.startDate)} until it’s due.`
    : startOn && t.dueDate && t.dueDate < today()
      ? 'It’s past due, so it’s on Today already. Pick a start if you’d like to note when you began.'
      : startOn && pendingStart && !t.dueDate
        ? `Starts ${pendingStart === today() ? 'today' : friendlyDate(pendingStart)} once you pick a due date.`
        : startOn
          ? 'Pick a start on or before the due date, and it’ll show on Today from then until it’s due.'
          : null;

  // A sub-task carries its task's area along with it.
  const shownArea = (isSub ? (t.parentArea ?? t.area) : t.area) ?? null;

  const switchStart = () => {
    if (startOn) {
      setStartOn(false);
      setPendingStart(null);
      if (t.startDate) save({ startDate: null });
      return;
    }
    // Switching it on never moves the due date. It starts today: saved now when it's due today or later, or held
    // until you pick a due date. Past due, the box opens for you to pick a day.
    setStartOn(true);
    if (t.dueDate && t.dueDate >= today()) save({ startDate: today() });
    else if (!t.dueDate) setPendingStart(today());
  };

  // On a phone the sheet stays short: Due, Area, and Status always, the rest once they hold something or you ask.
  const folded = mobile && !more;
  const shows = (has: boolean) => !folded || has;
  const hidden = [
    startsOn && !shows(!!t.startDate || startOn) ? 'start' : '',
    t.dueDate && !shows(!!t.dueTime) ? 'time' : '',
    (opts.repeat || !!t.recurrence) && !shows(!!t.recurrence) ? 'repeat' : '',
    (opts.priority || !!t.flagged) && !shows(!!t.flagged) ? 'priority' : '',
    opts.subtasks && (canNest || isSub) && !shows(isSub) ? 'part of' : '',
  ].filter(Boolean);

  const fields = (
    <>
      {/* The details, one row each, all built the same way: an icon and a label, then one field box. */}
      <div className="td-props" role="group" aria-label="Details">
        <Prop icon="calendar" label="Due">
          <div className="td-field td-field-date">
            <DateInput value={t.dueDate ?? ''} onChange={(e) => setDue(e.target.value || null)} label="Due date" />
            {t.dueDate && (
              <button type="button" className="td-field-x" aria-label="Clear the due date" onClick={() => save({ dueDate: null, dueTime: null, startDate: null })}>
                <Icon name="x" size={14} />
              </button>
            )}
          </div>
          <QuickDue value={t.dueDate} onChange={setDue} />
        </Prop>

        {startsOn && shows(!!t.startDate || startOn) && (
          <Prop icon="arrowRight" label="Start early" hint={startHint}>
            <div className={`td-field td-field-date${startOn ? '' : ' off'}`}>
              {startOn ? (
                <DateInput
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
              ) : (
                <span className="td-field-text muted">Off</span>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={startOn}
                aria-label="Start working on it early"
                className={`switch sm${startOn ? ' on' : ''}`}
                onClick={switchStart}
              >
                <span />
              </button>
            </div>
          </Prop>
        )}

        {t.dueDate && shows(!!t.dueTime) && (
          <Prop icon="clock" label="Time">
            <TimeField value={t.dueTime ?? null} onChange={(dueTime) => save({ dueTime })} />
          </Prop>
        )}

        <Prop icon={shownArea ? areas.icon(shownArea) : 'folder'} label="Area">
          {isSub ? (
            // A sub-task goes wherever its task goes, so its area shows here without being changeable.
            <div className="td-field read" title="Sub-tasks take the area of the task they belong to">
              <span className="td-field-text">
                {shownArea ? (
                  <>
                    <span className="td-area-dot" style={{ '--area': areas.color(shownArea) } as CSSProperties} /> {areas.name(shownArea)}
                  </>
                ) : (
                  <span className="muted">None</span>
                )}
              </span>
              <span className="small faint">From its task</span>
            </div>
          ) : (
            <AreaPicker value={t.area ?? null} onChange={(area) => save({ area })} />
          )}
        </Prop>

        {opts.statuses && (
          <Prop icon="tag" label="Status" htmlFor={`st-${t.id}`}>
            <StatusField id={`st-${t.id}`} task={t} list={opts.statusList} onChange={(stage) => save({ stage })} />
          </Prop>
        )}

 {(opts.repeat || !!t.recurrence) && shows(!!t.recurrence) && (
        <Prop icon="repeat" label="Repeat" htmlFor={`rep-${t.id}`}>
          <div className="td-field td-field-select">
            <select id={`rep-${t.id}`} aria-labelledby={`rep-${t.id}-label`} value={t.recurrence ?? ''} onChange={(e) => save({ recurrence: e.target.value || null })}>
              {/* A rule set some other way (like Mon and Thu) still shows as itself. */}
              {t.recurrence && !REPEATS.some(([v]) => v === t.recurrence) && <option value={t.recurrence}>{rhythm(t.recurrence).label}</option>}
              {REPEATS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <Icon name="chevron" size={13} />
          </div>
        </Prop>
        )}

        {(opts.priority || !!t.flagged) && shows(!!t.flagged) && (
        <Prop icon="flag" label="Priority">
          <div className="td-field">
            <span className={`td-field-text${t.flagged ? '' : ' muted'}`}>{t.flagged ? 'On' : 'Off'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={!!t.flagged}
              aria-label="Priority"
              className={`switch sm${t.flagged ? ' on' : ''}`}
              onClick={() => save({ flagged: !t.flagged })}
            >
              <span />
            </button>
          </div>
        </Prop>
        )}

        {opts.subtasks && (canNest || isSub) && shows(isSub) && (
          <Prop icon="corner" label="Part of">
            <ParentPicker taskId={t.id} value={t.parentId ?? null} onChange={(parentId) => save({ parentId })} />
          </Prop>
        )}
        {hidden.length > 0 && (
          <button type="button" className="td-more" onClick={() => setMore(true)}>
            <Icon name="plus" size={14} /> More: {hidden.join(', ')}
          </button>
        )}
      </div>

      <section className="td-section">
        <h3 className="td-head">Notes</h3>
        <div className="td-notes">
          <NoteEditor key={t.id} value={t.body} onSave={(body) => save({ body })} foldKey={`task:${t.id}`} placeholder="Add notes" minHeight={70} area={t.area ?? null} />
        </div>
      </section>

      {!isSub && (opts.subtasks || subs.length > 0) && (
        <section className="td-section">
          <h3 className="td-head">
            Sub-tasks {subs.length > 0 && <span className="td-count">{subs.filter((s) => s.status === 'done').length} of {subs.length}</span>}
          </h3>
          <ItemList items={subs} showParent={false} showArea={false} reorderable />
          <AddTask defaults={{ parentId: t.id }} placeholder="Add a sub-task" dueChips={{ parentDue: t.dueDate }} />
        </section>
      )}

      {!isSub && (
        <section className="td-section">
          <h3 className="td-head">
            Linked notes
            <span className="td-head-actions">
              <button className="btn ghost sm" onClick={() => nav(`/notes/new?taskId=${t.id}`)}>
                <Icon name="plus" size={14} /> Note
              </button>
              <button className="btn ghost sm" onClick={() => nav(`/notes/new?kind=meeting&taskId=${t.id}`)}>
                <Icon name="plus" size={14} /> Meeting
              </button>
            </span>
          </h3>
          {data && !data.notes.length ? (
            <p className="small faint td-empty">Notes and meetings you link to this task show up here.</p>
          ) : (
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
          )}
        </section>
      )}

      <div className="td-foot">
        {asPage && (
          <button
            className="btn primary"
            onClick={async () => {
              await save({ status: t.status === 'done' ? 'open' : 'done' });
            }}
          >
            <Icon name="check" size={16} /> {t.status === 'done' ? 'Reopen' : 'Mark done'}
          </button>
        )}
        <button
          className="btn ghost danger"
          onClick={async () => {
            if (onClose) onClose();
            else nav(-1);
            remove(`/api/tasks/${t.id}`, t.id, subs.length ? `Deleted with ${subs.length} sub-task${subs.length === 1 ? '' : 's'}` : 'Task deleted').catch(() =>
              ui.toast("Couldn't delete that task. Try again."),
            );
          }}
        >
          <Icon name="trash" size={16} /> Delete
        </button>
      </div>
    </>
  );

  // A step shows the task it belongs to above its name, as a way back there.
  const chip = isSub ? (
    <button className="td-crumb" onClick={() => ui.openItem({ id: t.parentId! } as TaskItem)}>
      <Icon name="corner" size={12} stroke={2} /> <span>{t.parentTitle}</span>
    </button>
  ) : null;

  if (asPage) {
    return (
      <div className="detail task-detail">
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

  const doneBtn = (
    <button
      type="button"
      className={`td-done${t.status === 'done' ? ' on' : ''}`}
      aria-pressed={t.status === 'done'}
      onClick={async () => {
        await save({ status: t.status === 'done' ? 'open' : 'done' });
        if (t.status !== 'done' && !t.recurrence) onClose?.();
      }}
    >
      <Icon name="check" size={15} stroke={2.2} /> {t.status === 'done' ? 'Done' : 'Mark done'}
    </button>
  );

  return (
    <div className="detail task-detail">
      <div className="detail-top">
        {chip ?? <span />}
        <span style={{ flex: 1 }} />
        {doneBtn}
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

/** One row of the details card: an icon and a label, then the field (and anything under it, like a hint). */
function Prop({ icon, label, htmlFor, hint, children }: { icon: IconName; label: string; htmlFor?: string; hint?: string | null; children: ReactNode }) {
  return (
    <div className="td-prop">
      <span className="td-prop-head">
        <Icon name={icon} size={17} />
        {/* Named for its field without being a click target: tapping a word shouldn't open a menu beside it. */}
        <span className="td-prop-label" id={htmlFor ? `${htmlFor}-label` : undefined}>
          {label}
        </span>
      </span>
      <div className="td-prop-value">
        {children}
        {hint && <span className="td-prop-hint small muted">{hint}</span>}
      </div>
    </div>
  );
}

/** The area, shown as its icon and name; tap to choose another (or none) from a short list. */
function AreaPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const areas = useAreas();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
  };
  return (
    <div className="td-pick" ref={box}>
      <button
        type="button"
        className="td-field td-pick-btn"
        style={value ? ({ '--area': areas.color(value) } as CSSProperties) : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Area: ${value ? areas.name(value) : 'none'}. Change area`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="td-field-text">
          {value ? (
            <>
              <span className="td-area-dot" /> {areas.name(value)}
            </>
          ) : (
            <span className="muted">None</span>
          )}
        </span>
        <Icon name="chevron" size={13} />
      </button>
      {open && (
        <ul className="td-pick-list" role="listbox" aria-label="Area">
          {areas.areas.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                role="option"
                aria-selected={value === a.id}
                className={value === a.id ? 'on' : ''}
                style={{ '--area': a.color } as CSSProperties}
                onClick={() => pick(a.id)}
              >
                <Icon name={areas.icon(a.id)} size={15} /> {a.name}
              </button>
            </li>
          ))}
          <li>
            <button type="button" role="option" aria-selected={!value} className={!value ? 'on' : ''} onClick={() => pick(null)}>
              <Icon name="x" size={15} /> No area
            </button>
          </li>
        </ul>
      )}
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

/** A task's optional time: a field reading "Add a time" until one is set, then the time with a way to clear it. */
function TimeField({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  if (!value && !editing)
    return (
      <button type="button" className="td-field" onClick={() => setEditing(true)}>
        <span className="td-field-text muted">Add a time</span>
        <Icon name="clock" size={15} />
      </button>
    );
  return (
    <div className="td-field td-field-time">
      <TimeInput value={value ?? ''} aria-label="Time" autoFocus={!value} onChange={(v) => onChange(v || null)} />
      <button
        type="button"
        className="td-field-x"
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
  useDialogFocus(drawer);
  return toBody(
    <div className="overlay" ref={overlay} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="drawer" ref={drawer} role="dialog" aria-modal="true" aria-label={`Task: ${task.title}`} tabIndex={-1}>
        <TaskDetail key={task.id} id={task.id} initial={task} onClose={close} />
      </div>
    </div>
  );
}

/** The sheet's own corners: rounded on top on a phone, square at the side on a wider screen. */
const drawerRadius = () => (window.matchMedia('(max-width: 819px)').matches ? '18px 18px 0 0' : '0px');

/** Your status labels, as a dropdown with the current one's color. A task with none yet reads as where it would be. */
function StatusField({ id, task, list, onChange }: { id: string; task: TaskItem; list: TaskStatus[]; onChange: (stage: string) => void }) {
  const current = statusOf(task, list);
  return (
    <div className="td-field td-field-select has-dot">
      <span className="td-status-dot" style={{ background: current?.color ?? 'var(--text-3)' }} aria-hidden="true" />
      <select id={id} aria-labelledby={`${id}-label`} value={current?.id ?? ''} onChange={(e) => onChange(e.target.value)}>
        {list.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" size={13} />
    </div>
  );
}

/**
 * Keyboard and screen readers stay with an open sheet: focus moves into it (the sheet itself, so a phone doesn't
 * pop its keyboard), Tab cycles inside it, and closing puts focus back on whatever opened it.
 */
export function useDialogFocus(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const before = document.activeElement as HTMLElement | null;
    el.focus({ preventScroll: true });
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const all = Array.from(
        el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'),
      ).filter((x) => x.offsetParent !== null);
      if (!all.length) return;
      const first = all[0];
      const last = all[all.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      } else if (!el.contains(at)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      // Back to the row (or button) that opened it, when it's still on the page.
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [ref]);
}
