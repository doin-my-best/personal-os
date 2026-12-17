import { toBody } from '../../lib/toBody';
import { fmtDate } from '../../lib/clock';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type CSSProperties, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { type Habit, type Item, type TodayData, addDays, api, clockLabel, friendlyDate, holdRefresh, localDate, parseDate, patchItem, today, useAct } from '../../api';
import { useAreas } from '../../areas';
import { useNow } from '../../components/DayLine';
import { AddEventLink, AddEventPanel, type EventDraft } from '../../components/AddEvent';
import { Icon } from '../../components/Icon';
import { menuProps } from '../../components/ContextMenu';
import { useTaskMenu } from '../../components/TaskMenu';
import { AddTask, Check, TitleText } from '../../components/Items';
import { MonthCalendar, monthOf } from '../../components/MonthCalendar';
import { NoteEditor } from '../../components/NoteEditor';
import { type DayEvents, type Slot, clock, slotsFor } from '../../components/Schedule';
import { dayFraction, useDaySpan } from '../../settings';
import { useIsMobile, useUI } from '../../ui';
import { announceDone, areaOf, buzz, finishDelay, reducedMotion } from '../finish';
import './dayview.css';

/*
 * Looking back and ahead from Today: one day at a time, in a full-screen layer of its own so it never feels like
 * today. Past days show what got done and what happened; future days are for planning. Swipe the day (or use the
 * arrow keys) to move one day, tap the strip to jump, or pick any date from the little month.
 */

/** Days the strip holds on each side of where it started, and how many more it adds near either end. */
const RANGE = 120;
const MORE = 60;

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && localDate(parseDate(s)) === s;

// Made once: the strip formats a few hundred days, and a fresh formatter for each is slow on a phone.
const fmtNarrow = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
const fmtFull = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const fmtMonth = new Intl.DateTimeFormat(undefined, { month: 'short' });
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'always' });

/** "3 days ago", "in 2 weeks": how far a day is from today, for the end of the day line. */
function distance(date: string, from: string) {
  const days = Math.round((parseDate(date).getTime() - parseDate(from).getTime()) / 86_400_000);
  const n = Math.abs(days);
  if (n < 14) return rtf.format(days, 'day');
  if (n < 60) return rtf.format(Math.round(days / 7), 'week');
  if (n < 365) return rtf.format(Math.round(days / 30.44), 'month');
  return rtf.format(Math.round(days / 365.25), 'year');
}

type Kind = 'past' | 'today' | 'future';
type Nav = { from?: string } | null;

export function DayViewPage() {
  const { date } = useParams();
  const loc = useLocation();
  if (!date || !isDay(date)) return <Navigate to={`/day/${today()}`} replace state={loc.state} />;
  return <DayView date={date} />;
}

function DayView({ date }: { date: string }) {
  const nav = useNavigate();
  const loc = useLocation();
  const qc = useQueryClient();
  const mobile = useIsMobile();
  const t = today();
  const kind: Kind = date < t ? 'past' : date > t ? 'future' : 'today';
  const [picker, setPicker] = useState(false);
  const pickerOpen = useRef(false);
  pickerOpen.current = picker;
  // Which side the next day slides in from: set just before moving, read as the new day mounts.
  const slide = useRef<0 | 1 | -1>(0);
  const layer = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  // Moving between days replaces the entry, so the browser's back button goes straight back to Today.
  const go = useCallback(
    (next: string) => {
      if (next === date) return;
      slide.current = next > date ? 1 : -1;
      nav(`/day/${next}`, { replace: true, state: loc.state });
    },
    [date, nav, loc.state],
  );
  const close = useCallback(() => {
    if ((loc.state as Nav)?.from === 'today') nav(-1);
    else nav('/', { replace: true });
  }, [loc.state, nav]);

  // A short memory for days other than today: browsing a few months shouldn't fill the copy saved on the device.
  const gcTime = date === t ? undefined : 60_000;
  const { data } = useQuery<TodayData>({ queryKey: ['today', date], queryFn: () => api(`/api/today?date=${date}`), gcTime });
  // Connected calendars come separately (the same request and key Today's schedule uses).
  const { data: ev } = useQuery<DayEvents>({ queryKey: ['events', date], queryFn: () => api(`/api/events?date=${date}`), gcTime });

  // The days on either side load quietly, so a swipe lands on a finished page.
  useEffect(() => {
    const id = window.setTimeout(() => {
      for (const n of [addDays(date, -1), addDays(date, 1)]) {
        const keep = n === today() ? undefined : 60_000;
        void qc.prefetchQuery({ queryKey: ['today', n], queryFn: () => api(`/api/today?date=${n}`), staleTime: 60_000, gcTime: keep });
        void qc.prefetchQuery({ queryKey: ['events', n], queryFn: () => api(`/api/events?date=${n}`), staleTime: 60_000, gcTime: keep });
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [date, qc]);

  // Each day starts at its top.
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    setScrolled(false);
  }, [date]);

  useEffect(() => {
    layer.current?.focus({ preventScroll: true });
  }, []);

  // Escape steps out (the month first, if it's open); the arrow keys move a day.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      const typing = /input|textarea|select/i.test(el.tagName) || el.isContentEditable;
      // Something on top (a task's drawer) handles its own keys.
      if (typing || document.querySelector('.overlay')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (pickerOpen.current) setPicker(false);
        else close();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        go(addDays(date, e.key === 'ArrowLeft' ? -1 : 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [date, go, close]);

  const swipe = useDaySwipe(body, (step) => go(addDays(date, step)));

  const d = parseDate(date);
  const eyebrow =
    kind === 'today' ? 'Today' : date === addDays(t, -1) ? 'Yesterday' : date === addDays(t, 1) ? 'Tomorrow' : kind === 'past' ? 'Looking back' : 'Looking ahead';
  const year = d.getFullYear() !== parseDate(t).getFullYear() ? d.getFullYear() : null;
  const title = d.toLocaleDateString(undefined, { weekday: 'long', month: mobile ? 'short' : 'long', day: 'numeric' });
  const enter = slide.current === 1 ? ' in-next' : slide.current === -1 ? ' in-prev' : '';

  return toBody(
    <div className="dv" ref={layer} role="dialog" aria-modal="true" aria-labelledby="dv-title" tabIndex={-1}>
      <div className={`dv-head${scrolled ? ' scrolled' : ''}`}>
        <div className="dv-inner">
          <div className="dv-bar">
            <button type="button" className="dv-close" onClick={close} aria-label="Back to Today">
              <Icon name="chevronLeft" size={16} stroke={2} />
              Today
            </button>
            <MonthPick date={date} open={picker} setOpen={setPicker} onPick={go} />
          </div>
          <p className="eyebrow dv-eyebrow">
            {eyebrow}
            {year && <span className="dv-year"> · {year}</span>}
          </p>
          <h1 className="title dv-title" id="dv-title">
            {title}
          </h1>
          <StateLine kind={kind} label={kind === 'today' ? null : distance(date, t)} />
          <DayStrip date={date} t={t} onPick={go} />
        </div>
      </div>

      <div className="dv-body" ref={body} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)} {...swipe.handlers}>
        <div key={date} className={`dv-inner dv-content${enter}${swipe.dx ? ' dragging' : ''}`} style={swipe.style}>
          {data ? <DayContent date={date} kind={kind} data={data} slots={slotsFor(data.meetings, ev?.events ?? data.events ?? [], date)} /> : <div className="dv-wait" aria-busy="true" />}
        </div>
      </div>
    </div>
  );
}

/* ---------- The day line: full for a past day, empty for one ahead, today where today is ---------- */

function StateLine({ kind, label }: { kind: Kind; label: string | null }) {
  const now = useNow();
  const span = useDaySpan();
  const at = kind === 'past' ? 1 : kind === 'future' ? 0 : dayFraction(now, span.start, span.end);
  const pct = `${(at * 100).toFixed(2)}%`;
  return (
    <div className={`day-line dv-line ${kind}`}>
      <div className="day-track">
        <div className="day-fill" style={{ width: pct }} aria-hidden="true" />
        <div className={`day-dot${kind === 'future' ? ' dv-hollow' : ''}`} style={{ left: pct }} aria-hidden="true" />
      </div>
      <span className="day-time">{label ?? fmtDate(now, { full: true })}</span>
    </div>
  );
}

/* ---------- The strip of days ---------- */

function DayStrip({ date, t, onPick }: { date: string; t: string; onPick: (d: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState(() => ({ from: addDays(date, -RANGE), to: addDays(date, RANGE) }));
  const jumped = useRef(false);
  // A jump past either end (from the month) starts the strip over around the new day.
  if (date < range.from || date > range.to) {
    jumped.current = true;
    setRange({ from: addDays(date, -RANGE), to: addDays(date, RANGE) });
  }
  const days = useMemo(() => {
    const out: { d: string; wd: string; n: number; label: string; month: string | null }[] = [];
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
      const x = parseDate(d);
      out.push({ d, wd: fmtNarrow.format(x), n: x.getDate(), label: fmtFull.format(x), month: x.getDate() === 1 ? fmtMonth.format(x) : null });
    }
    return out;
  }, [range.from, range.to]);

  // The chosen day sits in the middle: at once when the strip opens or starts over, smoothly after that. Only a new
  // day recenters it (a jump changes the day too), so browsing the strip by hand is never pulled back.
  const first = useRef(true);
  useLayoutEffect(() => {
    const strip = ref.current;
    const chip = strip?.querySelector<HTMLElement>(`[data-day="${date}"]`);
    if (!strip || !chip) return;
    const left = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    const instant = first.current || jumped.current || reducedMotion();
    strip.scrollTo({ left, behavior: instant ? 'auto' : 'smooth' });
    first.current = false;
    jumped.current = false;
  }, [date]);

  // More days near either end. Days added in front push the rest along, so the view is moved back to match.
  const grow = useRef<number | null>(null);
  const onScroll = () => {
    const s = ref.current;
    if (!s || grow.current !== null) return;
    if (s.scrollLeft + s.clientWidth > s.scrollWidth - 240) setRange((r) => ({ ...r, to: addDays(r.to, MORE) }));
    else if (s.scrollLeft < 240) {
      grow.current = s.scrollWidth;
      setRange((r) => ({ ...r, from: addDays(r.from, -MORE) }));
    }
  };
  useLayoutEffect(() => {
    const s = ref.current;
    if (!s || grow.current === null) return;
    s.scrollLeft += s.scrollWidth - grow.current;
    grow.current = null;
  }, [range.from]);

  return (
    <div className="dv-strip" ref={ref} onScroll={onScroll} role="group" aria-label="Days">
      {days.map((x) => [
        x.month && (
          <span key={`m${x.d}`} className="dv-mo" aria-hidden="true">
            {x.month}
          </span>
        ),
        <button
          key={x.d}
          type="button"
          data-day={x.d}
          className={`dv-chip${x.d === date ? ' sel' : ''}${x.d === t ? ' today' : ''}`}
          aria-pressed={x.d === date}
          aria-label={x.d === t ? `${x.label}, today` : x.label}
          onClick={() => onPick(x.d)}
        >
          <span className="dv-chip-wd">{x.wd}</span>
          <span className="dv-chip-n">{x.n}</span>
        </button>,
      ])}
    </div>
  );
}

/* ---------- The little month, for any date ---------- */

function MonthPick({ date, open, setOpen, onPick }: { date: string; open: boolean; setOpen: (o: boolean) => void; onPick: (d: string) => void }) {
  const [ym, setYm] = useState(() => monthOf(date));
  const wrap = useRef<HTMLDivElement>(null);
  // Opening shows the chosen day's month.
  useEffect(() => {
    if (open) setYm(monthOf(date));
  }, [open, date]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open, setOpen]);
  return (
    <div className="dv-pick" ref={wrap}>
      <button type="button" className="dv-cal" aria-label="Pick a date" title="Pick a date" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <Icon name="calendar" size={17} />
      </button>
      {open && (
        <div className="dv-picker" role="dialog" aria-label="Pick a date">
          <MonthCalendar
            ym={ym}
            setYm={setYm}
            selected={date}
            sticky
            marks={{}}
            legend={false}
            onSelect={(d) => {
              // null is the month's own Today button.
              onPick(d ?? today());
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

/* ---------- Swiping a day ---------- */

/** Swallow the click that follows a swipe, so letting go over a row doesn't also open it. */
function swallowNextClick(el: HTMLElement) {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  el.addEventListener('click', stop, { capture: true, once: true });
  window.setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 400);
}

/**
 * A sideways swipe on the day moves one day. It only counts as sideways once it's clearly so (more than 10px, and
 * half again as far across as down), so scrolling up and down stays easy; past 40px it moves on letting go. The day
 * follows the finger a little on the way, unless motion is reduced. Typing and the note's editor are left alone.
 */
function useDaySwipe(ref: React.RefObject<HTMLDivElement | null>, onStep: (step: 1 | -1) => void) {
  const g = useRef<{ id: number; x: number; y: number; sideways: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const reset = () => {
    g.current = null;
    setDx(0);
  };
  const handlers = {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === 'mouse' || !e.isPrimary) return;
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"], .cm-editor')) return;
      g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, sideways: false };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const s = g.current;
      if (!s || s.id !== e.pointerId) return;
      const mx = e.clientX - s.x;
      const my = e.clientY - s.y;
      if (!s.sideways) {
        if (Math.abs(mx) > 10 && Math.abs(mx) > 1.5 * Math.abs(my)) {
          s.sideways = true;
          ref.current?.setPointerCapture(e.pointerId);
        } else if (Math.abs(my) > 10) {
          // Up or down: that's a scroll, not a swipe.
          g.current = null;
          return;
        } else return;
      }
      if (!reducedMotion()) setDx(mx);
    },
    onPointerUp: (e: ReactPointerEvent) => {
      const s = g.current;
      if (!s || s.id !== e.pointerId) return reset();
      const mx = e.clientX - s.x;
      const my = e.clientY - s.y;
      if (s.sideways && ref.current) swallowNextClick(ref.current);
      reset();
      if (s.sideways && Math.abs(mx) > 40 && Math.abs(mx) > 1.5 * Math.abs(my)) onStep(mx < 0 ? 1 : -1);
    },
    onPointerCancel: () => reset(),
  };
  const style: CSSProperties | undefined = dx ? { transform: `translateX(${dx * 0.6}px)`, opacity: Math.max(0.4, 1 - Math.abs(dx) / 500) } : undefined;
  return { handlers, dx, style };
}

/* ---------- What's in a day ---------- */

function DayContent({ date, kind, data, slots }: { date: string; kind: Kind; data: TodayData; slots: Slot[] }) {
  const mobile = useIsMobile();
  const [adding, setAdding] = useState<EventDraft | null>(null);
  const done = useMemo(() => [...data.done].sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? '')), [data.done]);
  const met = data.habits.filter((h) => h.today >= h.target);
  const n = done.length;
  const things = `${n} ${n === 1 ? 'thing' : 'things'}`;

  if (kind === 'past')
    return (
      <>
        {/* Only what happened. What didn't get done waits in Catch up, never here. */}
        <p className="dv-lede">
          {n ? (
            <>
              You got <b>{things}</b> done.
            </>
          ) : (
            'A quiet day.'
          )}
        </p>
        {n > 0 && (
          <section className="section panel">
            <h2 className="h2">Done</h2>
            <DoneList items={done} />
          </section>
        )}
        {slots.length > 0 && (
          <section className="section panel">
            <h2 className="h2">Happened</h2>
            <EventList slots={slots} />
          </section>
        )}
        {data.daily.id && data.daily.body.trim() && <DailyNote date={date} body={data.daily.body} />}
        {met.length > 0 && <HabitsDone habits={met} />}
      </>
    );

  return (
    <>
      <Planned date={date} kind={kind} items={data.items} />
      {kind === 'today' && n > 0 && (
        <section className="section panel">
          <h2 className="h2">
            Done so far <span className="count">{n}</span>
          </h2>
          <DoneList items={done} />
        </section>
      )}
      <section className="section panel">
        <div className="ag-head">
          <h2 className="h2">On the calendar</h2>
          {!(adding && !mobile) && <AddEventLink onClick={() => setAdding('blank')} />}
        </div>
        {adding && <AddEventPanel sheet={mobile} date={date} draft={adding} onClose={() => setAdding(null)} />}
        {slots.length ? <EventList slots={slots} /> : <p className="dv-empty">{kind === 'today' ? 'Nothing else on the calendar.' : 'A clear calendar so far.'}</p>}
      </section>
      <DailyNote date={date} body={data.daily.body} />
    </>
  );
}

/** Open tasks due that day, each with a check, and a line to add more. */
function Planned({ date, kind, items }: { date: string; kind: Kind; items: Item[] }) {
  const act = useAct();
  const ui = useUI();
  const qc = useQueryClient();
  // Checked rows play the finish and stay put until the refresh takes them away.
  const [leaving, setLeaving] = useState<Set<string>>(() => new Set());
  const drop = (id: string) =>
    setLeaving((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
  // Once a row is gone from the list, it's done leaving.
  useEffect(() => {
    setLeaving((s) => (Array.from(s).every((id) => items.some((i) => i.id === id)) ? s : new Set(Array.from(s).filter((id) => items.some((i) => i.id === id)))));
  }, [items]);

  const complete = async (item: Item) => {
    if (leaving.has(item.id)) return;
    setLeaving((s) => new Set(s).add(item.id));
    buzz();
    if (date === today()) announceDone({ area: areaOf(qc, item), planned: true, step: !!item.parentId });
    // The save goes out now; the lists' refresh waits for the finish to play.
    const wait = finishDelay();
    holdRefresh(wait);
    const saving = act({ ...patchItem(item, { status: 'done' }), predict: false });
    await new Promise((r) => setTimeout(r, wait));
    try {
      const r = await saving;
      ui.toast(r?.rolledTo ? `Done. Next one ${friendlyDate(r.rolledTo).toLowerCase()}.` : 'Done', {
        label: 'Undo',
        run: () => {
          drop(item.id);
          void act(patchItem(item, r?.rolledTo ? { dueDate: item.dueDate } : { status: item.status }));
        },
      });
    } catch (e) {
      drop(item.id);
      ui.toast((e as Error).message);
    }
  };

  return (
    <section className="section panel">
      <h2 className="h2">
        Planned <span className="count">{items.length}</span>
      </h2>
      {items.length > 0 ? (
        <ul className="dv-list">
          {items.map((i) => (
            <PlanRow key={i.id} item={i} leaving={leaving.has(i.id)} onDone={() => void complete(i)} />
          ))}
        </ul>
      ) : (
        <p className="dv-empty">{kind === 'today' ? 'Nothing left on today. Enjoy the room to breathe.' : 'Nothing planned yet.'}</p>
      )}
      <AddTask defaults={{ dueDate: date }} placeholder="Add a task" requireArea />
    </section>
  );
}

function PlanRow({ item, leaving, onDone }: { item: Item; leaving: boolean; onDone: () => void }) {
  const ui = useUI();
  const areas = useAreas();
  const style = leaving && item.area ? ({ '--area-c': areas.color(item.area) } as CSSProperties) : undefined;
  const taskMenu = useTaskMenu();
  return (
    <li {...menuProps(() => taskMenu(item, { toggle: onDone, isPick: false }), `Actions for ${item.title}`)} className={`dv-row${leaving ? ' leaving' : ''}`} style={style}>
      <Check on={leaving} onClick={onDone} label={`Complete ${item.title}`} />
      <button type="button" className="dv-row-main" onClick={() => ui.openItem(item)}>
        <span className="dv-row-title">
          <TitleText text={item.title} />
        </span>
        {item.flagged && <Icon name="flag" size={13} stroke={2} className="dv-flag" />}
      </button>
      {item.dueTime && <span className="dv-when">{clockLabel(item.dueTime)}</span>}
      <AreaMark id={item.area} />
    </li>
  );
}

/** Finished tasks, in the order they got done. Tapping one opens it. */
function DoneList({ items }: { items: Item[] }) {
  const ui = useUI();
  return (
    <ul className="dv-list">
      {items.map((i) => (
        <li key={i.id} className="dv-row is-done">
          <span className="dv-tick" aria-hidden="true">
            <Icon name="check" size={12} stroke={3} />
          </span>
          <button type="button" className="dv-row-main" onClick={() => ui.openItem(i)}>
            <span className="dv-row-title">
              <TitleText text={i.title} />
            </span>
          </button>
          {i.completedAt && <span className="dv-when">{fmtDate(new Date(i.completedAt), { full: true })}</span>}
          <AreaMark id={i.area} />
        </li>
      ))}
    </ul>
  );
}

/** An area as its icon in a soft circle of its color. */
function AreaMark({ id }: { id: string | null }) {
  const areas = useAreas();
  const a = areas.get(id);
  if (!a) return <span className="dv-area none" aria-hidden="true" />;
  return (
    <span className="dv-area" style={{ '--area': a.color } as CSSProperties} role="img" aria-label={a.name} title={a.name}>
      <Icon name={areas.icon(id)} size={12} stroke={2} />
    </span>
  );
}

/** Events and meetings by start time: just the name, with all-day ones first. */
function EventList({ slots }: { slots: Slot[] }) {
  return (
    <ul className="dv-list">
      {slots.map((s) => (
        <li key={s.key} className="dv-ev">
          <span className="dv-ev-time">{s.start === null ? 'All day' : clock(s.start)}</span>
          <i className="dv-ev-dot" style={{ background: s.color ?? 'var(--work)' }} aria-hidden="true" />
          <span className="dv-ev-title">{s.title}</span>
        </li>
      ))}
    </ul>
  );
}

/** The day's note, in the same editor Today uses. */
function DailyNote({ date, body }: { date: string; body: string }) {
  const act = useAct();
  return (
    <section className="section panel">
      <h2 className="h2" style={{ marginBottom: 10 }}>
        Daily note
      </h2>
      <NoteEditor
        value={body}
        onSave={(b) => act({ path: `/api/daily/${date}`, method: 'PUT', body: { body: b } })}
        foldKey={`daily:${date}`}
        placeholder={date > today() ? 'Plan the day' : 'Write about the day'}
        minHeight={80}
      />
    </section>
  );
}

/** Habits met that day, as small chips. */
function HabitsDone({ habits }: { habits: Habit[] }) {
  const areas = useAreas();
  return (
    <section className="section panel">
      <h2 className="h2">Habits</h2>
      <ul className="dv-habits">
        {habits.map((h) => (
          <li key={h.id} className="dv-habit" style={{ '--area': h.area ? areas.color(h.area) : 'var(--accent)' } as CSSProperties}>
            <Icon name="check" size={12} stroke={3} />
            {h.name}
          </li>
        ))}
      </ul>
    </section>
  );
}
