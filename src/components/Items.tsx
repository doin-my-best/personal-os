import { eventStart, fmtHHMM, plus30, toHHMM, toMin } from '../lib/clock';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseQuick, parseTaskWhen } from '../../server/lib/quickadd';
import type { CSSProperties, ReactNode } from 'react';
import { type Item, addDays, clockLabel, friendlyDate, holdRefresh, parseDate, newId, patchItem, today, useAct, useApi, useRemove, workingLabel } from '../api';
import { useAreas } from '../areas';
import { announceDone, areaOf, buzz, finishBuzz, finishDelay } from '../features/finish';
import { useUI } from '../ui';
import { AreaChips, matchAreaTag } from './AreaPick';
import { AreaTag } from './AreaTag';
import { Icon } from './Icon';
import { menuProps } from './ContextMenu';
import { useTaskMenu } from './TaskMenu';
import { defaultOpen, statusOf } from '../lib/taskOptions';
import { ReorderList, SwipeRow } from './Swipe';
import { rememberRow, rowsOnPage, selection, useSelection } from '../lib/selection';
import { TimeInput } from './TimeInput';
import { useSettings, useTaskOptions } from '../settings';

/** A task title, as typed. */
export function TitleText({ text }: { text: string }) {
  return <>{text}</>;
}

export function Check({
  on,
  waiting,
  square,
  star,
  onClick,
  label,
  tabIndex,
}: {
  on?: boolean;
  waiting?: boolean;
  square?: boolean;
  star?: boolean;
  onClick: () => void;
  label: string;
  tabIndex?: number;
}) {
  return (
    <button
      type="button"
      tabIndex={tabIndex}
      className={`check${on ? ' on' : ''}${waiting ? ' waiting' : ''}${square ? ' square' : ''}${star && !on ? ' star' : ''}`}
      aria-label={label}
      aria-pressed={!!on}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <Icon name="check" size={13} stroke={3} />
      {/* One of today's Daybreak picks: a small star inside the circle until it's done. */}
      {star && !on && <Icon name="star" size={11} stroke={2} className="check-star" />}
    </button>
  );
}

type RowProps = {
  item: Item;
  showDate?: boolean;
  showParent?: boolean;
  showArea?: boolean;
  handle?: ReactNode;
  /** Ask for an area before a task without one can be completed (Today). Steps take their task's area. */
  requireArea?: boolean;
  /** One of your Daybreak picks for today: a small star by the title. */
  starred?: boolean;
};

export function ItemRow({ item, showDate = true, showParent = true, showArea = true, handle, requireArea, starred }: RowProps) {
  const act = useAct();
  const ui = useUI();
  // Today's Daybreak picks are starred wherever the task shows up: Today, Tasks, an area.
  const { data: settings } = useSettings();
  const isPick = starred ?? (settings?.daybreak?.date === today() && settings.daybreak.picks.includes(item.id));
  const [completing, setCompleting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const qc = useQueryClient();
  const areas = useAreas();
  const finishArea = completing ? (picked ?? areaOf(qc, item)) : null;
  const done = item.status === 'done';
  const needsArea = !!requireArea && !item.area && !item.parentId;
  const late = item.dueDate && item.dueDate < today() && !done;
  const [openSteps, setOpenSteps] = useState(() => stepsOpen().has(item.id));
  const taskMenu = useTaskMenu();
  const opts = useTaskOptions();
  // A status shows when it says something: not on finished tasks, and not the plain starting one.
  const st = opts.statuses && !done ? statusOf(item, opts.statusList) : null;
  const showStatus = st && st.id !== defaultOpen(opts.statusList)?.id ? st : null;
  const toggleSteps = () => {
    const next = !openSteps;
    setOpenSteps(next);
    rememberSteps(item.id, next);
  };

  const toggle = async (area?: string) => {
    if (done) {
      await act(patchItem(item, { status: 'open' }));
      return;
    }
    if (needsArea && !area) {
      setPicking((p) => !p);
      return;
    }
    setPicking(false);
    setPicked(area ?? null);
    setCompleting(true);
    finishBuzz();
    announceDone({
      area: area ?? areaOf(qc, item),
      planned: item.dueDate === today() || !!item.recurrence,
      step: !!item.parentId,
      clearedToday: todayLeftAfter(qc, item.id) === 0,
    });
    // The save goes out now; only the lists' refresh waits, so the check can fill, pop, and the row tuck away
    // before the finished task leaves the list.
    const wait = finishDelay();
    holdRefresh(wait);
    // The row shows its own finished state, so the cached copy isn't touched until the refresh (that would pull
    // the row out mid-celebration).
    const saving = act({ ...patchItem(item, area ? { status: 'done', area } : { status: 'done' }), predict: false });
    await new Promise((r) => setTimeout(r, wait));
    try {
      const r = await saving;
      // Undo puts it back as it was: the same status, or (for a repeating task) the same date.
      const undo = { label: 'Undo', run: () => void act(patchItem(item, r.rolledTo ? { dueDate: item.dueDate } : { status: item.status })) };
      ui.toast(r.rolledTo ? `Done. Next one ${friendlyDate(r.rolledTo).toLowerCase()}.` : 'Done', undo);
      if (r.rolledTo) setCompleting(false);
    } catch (e) {
      setCompleting(false);
      ui.toast((e as Error).message);
    }
  };

  const remove = useRemove();
  const pickedNow = useSelection().has(item.id);
  rememberRow(item);

  /** Keys on a row: move between rows, pick several, and act on a task without opening it. */
  const onRowKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.metaKey || e.ctrlKey) return;
    const k = e.key;
    const rows = Array.from(document.querySelectorAll<HTMLButtonElement>('.main .row.task .row-main'));
    const at = rows.indexOf(e.currentTarget);
    const go = (d: number) => {
      const next = rows[at + d];
      if (!next) return;
      if (e.shiftKey) {
        selection.add(item);
        const it = rowsOnPage().find((x) => x.id === next.closest<HTMLElement>('.row.task')?.dataset.id)?.item;
        if (it) selection.add(it);
      }
      next.focus();
    };
    const due = (d: string | null, label: string) => {
      const was = item.dueDate;
      act(patchItem(item, { dueDate: d }))
        .then(() => ui.toast(label, { label: 'Undo', run: () => void act(patchItem(item, { dueDate: was })) }))
        .catch((err) => ui.toast((err as Error).message));
    };
    if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) {
      // Alt with an arrow moves the task in a list you can reorder.
      const h = e.currentTarget.closest('.row.task')?.querySelector<HTMLElement>('.drag-handle');
      if (!h) return;
      e.preventDefault();
      h.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      requestAnimationFrame(() => e.currentTarget?.isConnected && e.currentTarget.focus());
      return;
    }
    if (e.altKey) return;
    if (k === 'ArrowDown' || k === 'j') go(1);
    else if (k === 'ArrowUp' || k === 'k') go(-1);
    else if (k === 'ArrowRight' && item.subTotal > 0 && !openSteps) toggleSteps();
    else if (k === 'ArrowLeft' && openSteps) toggleSteps();
    else if (k === 'x') void toggle();
    else if (k === 't') due(today(), 'Due today');
    else if (k === 'm') due(addDays(today(), 1), 'Moved to tomorrow');
    else if (k === 'w') due(nextMonday(), 'Moved to next week');
    else if (k === 'Delete' || k === 'Backspace') void remove(`/api/tasks/${item.id}`, item.id, 'Task deleted').catch(() => ui.toast('Couldn’t delete that. Try again.'));
    else if (k === 'Escape' && selection.size()) selection.clear();
    else return;
    e.preventDefault();
  };
  /** Ctrl or ⌘ click picks one more; Shift click picks a run; a plain click opens it (and lets go of any picks). */
  const onRowClick = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      return selection.toggle(item);
    }
    if (e.shiftKey) {
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      return selection.range(item, rowsOnPage());
    }
    selection.clear();
    ui.openItem(item);
  };

  const tomorrow = async () => {
    const was = item.dueDate;
    try {
      await act(patchItem(item, { dueDate: addDays(today(), 1) }));
      ui.toast('Moved to tomorrow', { label: 'Undo', run: () => void act(patchItem(item, { dueDate: was })) });
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };

  return (
    <>
    <SwipeRow disabled={done || completing} onDone={() => void toggle()} onTomorrow={() => void tomorrow()} onPick={() => ui.openItem(item)}>
    <div
      {...menuProps(() => taskMenu(item, { toggle: () => void toggle(), isPick }), `Actions for ${item.title}`)}
      data-id={item.id}
      className={`row task${completing ? ' done-anim' : ''}${done ? ' is-done' : ''}${handle ? ' has-handle' : ''}${pickedNow ? ' picked' : ''}`}
      style={completing && finishArea ? ({ '--area-c': areas.color(finishArea) } as CSSProperties) : undefined}
    >
      {handle}
      <Check
        on={done || completing}
        star={isPick}
        onClick={() => void toggle()}
        label={done ? `Reopen ${item.title}` : `Complete ${item.title}${isPick ? ', one of today’s picks' : ''}`}
        tabIndex={-1}
      />
      <button
        type="button"
        className="row-main"
        aria-selected={pickedNow || undefined}
        aria-keyshortcuts="x t m w Delete"
        onClick={onRowClick}
        onKeyDown={onRowKey}
      >
        <span className="row-title">
          <TitleText text={item.title} />
          {item.flagged && (
            <span className="chip flag" aria-label="Priority">
              <Icon name="flag" size={13} stroke={2} />
            </span>
          )}
        </span>
        <span className="subline">
          {showParent && item.parentId && (
            <span className="chip">
              <Icon name="corner" size={11} stroke={2} />
              {item.parentTitle}
            </span>
          )}
          {showArea && !item.parentId && item.area && <AreaTag id={item.area} quiet />}
          {showStatus && (
            <span className="status-tag" style={{ '--st': showStatus.color } as CSSProperties}>
              {showStatus.label}
            </span>
          )}
          {item.subTotal > 0 &&
            (item.parentId ? (
              <span className="subcount" aria-label={`${item.subTotal - item.subOpen} of ${item.subTotal} sub-tasks done`}>
                <Icon name="list" size={12} /> {item.subTotal - item.subOpen}/{item.subTotal}
              </span>
            ) : (
              // Tapping the count opens the steps under the task (it sits inside the row's button, so it's a span).
              <span
                className={`subcount steps-toggle${openSteps ? ' on' : ''}`}
                aria-expanded={openSteps}
                aria-label={`${item.subTotal - item.subOpen} of ${item.subTotal} sub-tasks done. ${openSteps ? 'Hide' : 'Show'} sub-tasks`}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSteps();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleSteps();
                  }
                }}
              >
                <Icon name="list" size={12} /> {item.subTotal - item.subOpen}/{item.subTotal}
                <Icon name="chevron" size={11} stroke={2.4} className="steps-arrow" />
              </span>
            ))}
          {item.recurrence && <Icon name="repeat" size={13} />}
          {workingLabel(item) ? (
            // Working toward a deadline: how long is left, wherever it shows (Today included).
            <span className="when working">{workingLabel(item)}</span>
          ) : (showDate && item.dueDate) || item.dueTime ? (
            <span className={`when${late ? ' late' : ''}`}>
              {[
                showDate && item.dueDate ? (item.startDate && item.startDate !== item.dueDate ? `${friendlyDate(item.startDate)} to ${friendlyDate(item.dueDate)}` : friendlyDate(item.dueDate)) : '',
                clockLabel(item.dueTime),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          ) : null}
        </span>
      </button>
    </div>
    {picking && (
      <div className="area-need">
        <span className="area-need-hint">Pick an area to finish this</span>
        <AreaChips label={`Area for ${item.title}`} onPick={(id) => void toggle(id)} />
      </div>
    )}
    </SwipeRow>
    {openSteps && item.subTotal > 0 && !item.parentId && !done && <StepsPeek id={item.id} />}
    </>
  );
}

/* ---------- Steps, opened under their task ---------- */

const STEPS_KEY = 'pos-steps-open';
/** Which tasks have their steps open, kept on this device so lists come back the way you left them. */
function stepsOpen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(STEPS_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function rememberSteps(id: string, open: boolean) {
  const s = stepsOpen();
  if (open) s.add(id);
  else s.delete(id);
  try {
    localStorage.setItem(STEPS_KEY, JSON.stringify([...s].slice(-200)));
  } catch {}
}

function StepsPeek({ id }: { id: string }) {
  const { data } = useApi<{ subtasks: Item[] }>(`/api/tasks/${id}`, ['task', id]);
  const act = useAct();
  const ui = useUI();
  const steps = data?.subtasks ?? [];
  if (!data) return <div className="steps-peek loading" aria-hidden="true" />;
  return (
    <ul className="steps-peek" aria-label="Steps">
      {steps.map((st) => {
        const on = st.status === 'done';
        return (
          <li key={st.id} className={on ? 'is-done' : ''}>
            <Check
              on={on}
              onClick={() =>
                void act(patchItem(st, { status: on ? 'open' : 'done' })).catch((e) => ui.toast((e as Error).message))
              }
              label={on ? `Reopen ${st.title}` : `Complete ${st.title}`}
            />
            <button type="button" className="steps-peek-title" onClick={() => ui.openItem(st)}>
              {st.title}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A list of task rows. With `reorderable`, rows can be dragged into a new order (a handle on
 * hover on desktop; press and hold on a phone), saved through POST /api/tasks/reorder.
 */
export function ItemList({
  items,
  empty,
  reorderable,
  stars,
  ...rest
}: { items: Item[]; empty?: string; reorderable?: boolean; stars?: Set<string> } & Omit<RowProps, 'item' | 'handle' | 'starred'>) {
  const act = useAct();
  const ui = useUI();
  if (!items.length) return empty ? <p className="empty">{empty}</p> : null;
  if (reorderable && items.length > 1) {
    return (
      <ReorderList
        items={items}
        onReorder={(ids) => act({ path: '/api/tasks/reorder', body: { ids } }).catch((e: Error) => ui.toast(e.message))}
        renderRow={(item, d) => (
          <div {...d.holdProps}>
            <ItemRow item={item} handle={d.handle} starred={stars?.has(item.id)} {...rest} />
          </div>
        )}
      />
    );
  }
  return (
    <ul className="rows">
      {items.map((i) => (
        <li key={i.id}>
          <ItemRow item={i} starred={stars?.has(i.id)} {...rest} />
        </li>
      ))}
    </ul>
  );
}

/** "14:30" as "2:30 PM", "14:00" as "2 PM". */
const timeLabel = (hhmm: string) => fmtHHMM(hhmm);

/**
 * Inline "add a task" line. With `requireArea`, the task needs an area before it's added: pick one
 * from the chips under the input, or type a #tag.
 *
 * With `events` (Today), the same line adds events too: a Task / Event switch sits at the right, and words with a
 * time in them ("SLT discussion at 2pm") flip it to Event on their own. A tap on either pill wins over the guess
 * until the line is cleared. Events don't need an area; a #tag or a chip still sets one.
 */
export function AddTask({
  defaults,
  placeholder = 'Add a task',
  requireArea,
  events,
  startAs,
  confirm,
  onAdded,
  eventOnly,
  times,
  autoFocus,
  dueChips,
}: {
  defaults: Record<string, unknown>;
  placeholder?: string;
  requireArea?: boolean;
  events?: { date: string };
  /** Start in event mode (Daybreak's add row is for events). */
  startAs?: 'event';
  /** Daybreak: an area tap only chooses, an Add button at the end does the adding, and a moment of "Added" follows. */
  confirm?: boolean;
  /** Told about each thing added, so the page can list them. */
  onAdded?: (x: { kind: 'task' | 'event'; title: string; area: string | null; when?: string }) => void;
  /** The agenda's add row: events only, no Task/Event switch. */
  eventOnly?: boolean;
  /** Start and end ("HH:MM") to begin with, such as a free gap that was tapped. */
  times?: { start: string; end: string };
  autoFocus?: boolean;
  /** Steps: due-date chips under the row (Today, Tomorrow, Next week, its task's date, or any date). */
  dueChips?: { parentDue?: string | null };
}) {
  const act = useAct();
  const ui = useUI();
  const areas = useAreas();
  const [v, setV] = useState('');
  const [area, setArea] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [nudge, setNudge] = useState(false);
  /** The pill the person tapped, if any; otherwise the words decide. */
  const [forced, setForced] = useState<'task' | 'event' | null>(eventOnly ? 'event' : (startAs ?? null));
  // An event without a time in the words starts at the next whole hour and runs 30 minutes, unless you change it
  // here or switch it to all day.
  const [evStart, setEvStart] = useState<string | null>(times?.start ?? null);
  const [evEnd, setEvEnd] = useState<string | null>(times?.end ?? null);
  const [allDay, setAllDay] = useState(false);
  /** A due date chosen from the chips; a date in the words still wins. */
  const [due, setDue] = useState<string | null>(null);
  const newOnToday = useRef(false);
  newOnToday.current = useTaskOptions().newTaskDate === 'today';
  const dueRef = useRef(due);
  dueRef.current = due;
  const input = useRef<HTMLInputElement>(null);
  /** The moment after an add (confirm mode): the row softens and says so. */
  const [added, setAdded] = useState<string | null>(null);
  const addedTimer = useRef<number | undefined>(undefined);
  const celebrate = (msg: string) => {
    if (!confirm) return;
    window.clearTimeout(addedTimer.current);
    setAdded(msg);
    addedTimer.current = window.setTimeout(() => setAdded(null), 1400);
  };
  useEffect(() => () => window.clearTimeout(addedTimer.current), []);
  const wrap = useRef<HTMLDivElement>(null);
  // The latest text, read by blur and chip taps so a commit never sees a stale value or adds twice.
  const text = useRef('');
  text.current = v;
  const quick = useMemo(
    () => (events && v.trim() ? parseQuick(v, { today: events.date, areas: areas.areas.map((a) => ({ id: a.id, name: a.name })) }) : null),
    [events, v, areas.areas],
  );
  const mode: 'task' | 'event' = !events ? 'task' : (forced ?? (quick?.found.time ? 'event' : 'task'));
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const tagged = requireArea ? matchAreaTag(v, areas.areas) : { title: v.trim(), area: null };
  const chosen = mode === 'event' ? (quick?.area ?? area) : (tagged.area ?? area);

  const clear = () => {
    text.current = '';
    setV('');
    setArea(null);
    setNudge(false);
    setForced(eventOnly ? 'event' : (startAs ?? null));
    setEvStart(null);
    setEvEnd(null);
    setAllDay(false);
    setDue(null);
  };
  // Today, the next whole hour; any other day, the morning.
  const start = evStart ?? eventStart(events?.date ?? today(), today());
  const end = evEnd ?? plus30(start);

  /** Adds the event the words describe: on the day they name (or this one), at their time, in their #area or the chip. */
  const addEvent = (pick?: string) => {
    if (!events) return;
    const q = parseQuick(text.current, { today: events.date, areas: areas.areas.map((a) => ({ id: a.id, name: a.name })) });
    if (!q.title.trim()) return;
    const where = pick ?? q.area ?? area;
    // Events need an area too, same as tasks; nothing typed is lost while it asks.
    if (requireArea && !where) {
      setNudge(true);
      return;
    }
    const timed = q.startTime ? { startTime: q.startTime, endTime: q.endTime } : allDay ? { startTime: null, endTime: null } : { startTime: start, endTime: end };
    clear();
    const title = q.title.trim();
    act({
      path: '/api/events',
      body: { id: newId(), title, date: q.found.date ? q.date : events.date, ...timed, area: where },
    })
      .then(() => {
        celebrate('Event added');
        onAdded?.({ kind: 'event', title, area: where, when: timed.startTime ? `${timeLabel(timed.startTime)}${timed.endTime ? ` to ${timeLabel(timed.endTime)}` : ''}` : 'All day' });
      })
      .catch((err) => ui.toast((err as Error).message));
  };

  /** Adds what's typed. On Today an area is needed first: without one, nothing is lost and the chips ask for it. */
  const add = async (pick?: string) => {
    if (modeRef.current === 'event') return addEvent(pick);
    const raw = text.current;
    const t = requireArea ? matchAreaTag(raw, areas.areas) : { title: raw.trim(), area: null };
    // A day in the words ("friday", "dec 12", "in 3 days") becomes the task's date.
    const when = parseTaskWhen(t.title, today());
    if (!when.date && dueRef.current) when.date = dueRef.current;
    // Settings › Tasks › New tasks: with no date given anywhere, it can land on today.
    if (!when.date && !defaults.dueDate && !defaults.parentId && newOnToday.current) when.date = today();
    const title = when.title.trim().slice(0, 200);
    if (!title) return;
    const where = pick ?? t.area ?? area;
    if (requireArea && !where) {
      setNudge(true);
      return;
    }
    clear();
    try {
      await act({
        path: '/api/tasks',
        body: {
          title,
          ...defaults,
          ...(requireArea ? { area: where } : {}),
          ...(when.date ? { dueDate: when.date, dueTime: when.time } : {}),
          ...(when.flagged ? { flagged: true } : {}),
        },
      });
      celebrate('Task added');
      onAdded?.({ kind: 'task', title, area: requireArea ? where : null, when: when.date && when.date !== today() ? friendlyDate(when.date) : undefined });
    } catch (err) {
      ui.toast((err as Error).message);
    }
  };

  const open = requireArea && (focused || !!v.trim());
  const kindSwitch = (
    <span className="add-kind" role="group" aria-label="Add as">
              {(startAs === 'event' ? (['event', 'task'] as const) : (['task', 'event'] as const)).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`add-kind-pill${mode === k ? ' on' : ''}`}
                  aria-pressed={mode === k}
                  // Keep the keyboard up and the line as typed: choosing a kind doesn't add anything.
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setForced(k)}
                >
                  {k === 'task' ? 'Task' : 'Event'}
                </button>
              ))}
            </span>
  );
  return (
    <div ref={wrap} className={`add-wrap${open ? ' open' : ''}${confirm ? ' confirm' : ''}${added ? ' added' : ''}`}>
      {added && (
        <div className="add-done" role="status">
          <Icon name="check" size={18} /> {added}
        </div>
      )}
      <form
        className="add-row"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Icon name="plus" size={18} />
        <input
          ref={input}
          autoFocus={autoFocus}
          value={v}
          onChange={(e) => {
            setV(e.target.value);
            setNudge(false);
          }}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            // Moving to the time fields (or anything else in this row) isn't leaving it.
            if (wrap.current?.contains(e.relatedTarget as Node | null)) return;
            setFocused(false);
            // Leaving the row keeps what you typed: it's added, never left half-done. (In Daybreak the Add button does it.)
            if (!confirm) void add();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              clear();
              e.currentTarget.blur();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
        />
        {open && !confirm && !!v.trim() && (
          <button type="submit" className={`btn sm add-go${chosen || !requireArea ? ' primary' : ''}`} onMouseDown={(e) => e.preventDefault()}>
            {chosen || !requireArea ? 'Add' : 'Pick an area'}
          </button>
        )}
        {events && !eventOnly && !open && kindSwitch}
      </form>
      {events && open && (
        <div className="add-kind-line">
          {!eventOnly && kindSwitch}
          {mode === 'event' && !!v.trim() && quick?.startTime && (
            <span className="add-preview small muted" aria-live="polite">
              Event · {quick.found.date && quick.date !== events.date ? `${friendlyDate(quick.date)} · ` : ''}
              {`${timeLabel(quick.startTime)}${quick.endTime ? ` to ${timeLabel(quick.endTime)}` : ''}`}
              {chosen ? ` · ${areas.areas.find((a) => a.id === chosen)?.name ?? ''}` : ''}
            </span>
          )}
          {/* No time in the words: a start and end you can change, or all day. */}
          {mode === 'event' && !quick?.startTime && (
            <span className="add-when">
              {!allDay && (
                <>
                  <TimeInput className="add-time" value={start} onChange={(t) => (setEvStart(t), setEvEnd(plus30(t)))} aria-label="Starts" />
                  <span className="small muted">to</span>
                  <TimeInput className="add-time" value={end} from={start} onChange={setEvEnd} aria-label="Ends" />
                </>
              )}
              <button
                type="button"
                className={`add-kind-pill${allDay ? ' on' : ''}`}
                aria-pressed={allDay}
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setAllDay((a) => !a)}
              >
                All day
              </button>
            </span>
          )}
        </div>
      )}
      {mode === 'task' && !!v.trim() && <Understood text={v} />}
      {dueChips && (focused || !!v || !!due) && <DueChips value={due} parentDue={dueChips.parentDue ?? null} onPick={(d) => (setDue(d), input.current?.focus())} />}
      {open && (
        <div className={`add-areas${nudge ? ' nudge' : ''}`}>
          {nudge && !focused && <p className="add-hint">Pick an area to add this.</p>}
          <AreaChips
            value={chosen}
            onPick={(id) => {
              setNudge(false);
              // With something typed, a tap on an area adds it right away (in Daybreak it just chooses).
              if (confirm) setArea(id);
              else if (text.current.trim()) void add(id);
              else setArea(id);
            }}
            label={mode === 'event' ? 'Area for the new event' : 'Area for the new task'}
          />
        </div>
      )}
      {confirm && open && (
        <button
          type="button"
          className="btn primary add-confirm"
          disabled={!v.trim() || (requireArea && !chosen)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void add()}
        >
          {!v.trim() ? `Type ${mode === 'event' ? 'an event' : 'a task'} to add` : requireArea && !chosen ? 'Pick an area' : `Add ${mode === 'event' ? 'event' : 'task'}`}
        </button>
      )}
    </div>
  );
}

/** How many of today's tasks would still be open once this one is done (null when today isn't loaded). */
function todayLeftAfter(qc: ReturnType<typeof useQueryClient>, id: string): number | null {
  const t = qc.getQueryData<{ items?: { id: string; status?: string; kind?: string }[] }>(['today', today()]);
  if (!t?.items) return null;
  return t.items.filter((i) => i.id !== id && i.status !== 'done' && i.kind !== 'event').length;
}

/** Due-date chips for a new step: the quick days, its task's date, or any date from the picker. */
function DueChips({ value, parentDue, onPick }: { value: string | null; parentDue: string | null; onPick: (d: string | null) => void }) {
  const t = today();
  const dow = parseDate(t).getDay();
  const quick: [string, string][] = [
    ['Today', t],
    ['Tomorrow', addDays(t, 1)],
    ['Next week', addDays(t, (8 - dow) % 7 || 7)],
  ];
  if (parentDue && !quick.some(([, d]) => d === parentDue)) quick.push([`With its task · ${friendlyDate(parentDue)}`, parentDue]);
  const custom = value && !quick.some(([, d]) => d === value) ? value : null;
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div className="chip-row add-due" aria-label="Due date for the new sub-task">
      {quick.map(([label, d]) => (
        <button key={label} type="button" className={`pill${value === d ? ' on' : ''}`} aria-pressed={value === d} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(value === d ? null : d)}>
          {label}
        </button>
      ))}
      {custom ? (
        <button type="button" className="pill on" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(null)} aria-label={`Due ${friendlyDate(custom)}, tap to clear`}>
          {friendlyDate(custom)} <Icon name="x" size={12} />
        </button>
      ) : (
        <label className="pill add-due-pick">
          <Icon name="calendar" size={13} /> Pick a date
          <input
            ref={picker}
            type="date"
            value=""
            tabIndex={-1}
            onClick={(e) => {
              try {
                e.currentTarget.showPicker();
              } catch {
                /* older browsers open it on their own */
              }
            }}
            onChange={(e) => e.target.value && onPick(e.target.value)}
          />
        </label>
      )}
    </div>
  );
}

/** Next Monday (a week from today if today is Monday). */
export function nextMonday() {
  const t = today();
  const dow = parseDate(t).getDay();
  return addDays(t, (8 - dow) % 7 || 7);
}

/** What the add row understood from your words, as you type: the day, the time, and priority. */
function Understood({ text }: { text: string }) {
  const p = parseTaskWhen(text, today());
  const bits = [p.date && friendlyDate(p.date), p.time && clockLabel(p.time), p.flagged && 'Priority'].filter(Boolean) as string[];
  if (!bits.length) return null;
  return (
    <p className="add-understood small" aria-live="polite">
      {bits.map((b) => (
        <span key={b} className="pill on">
          {b}
        </span>
      ))}
    </p>
  );
}
