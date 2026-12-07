import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseQuick } from '../../server/lib/quickadd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { type EventDetail, type Occurrence, addDays, api, localDate, newId, parseDate, today, useAct, useApi, useRemove } from '../api';
import { useAreas } from '../areas';
import { Icon } from '../components/Icon';
import { type DayMarks, MonthCalendar, monthOf } from '../components/MonthCalendar';
import { NoteEditor } from '../components/OutlineEditor';
import { PageHeader } from '../components/PageHeader';
import { useNow } from '../components/Schedule';
import { useDismiss, useIsMobile, useMedia, useUI } from '../ui';
import { PeoplePicker } from './Notes';

/* Your calendar: your own events first, with connected calendars shown alongside. */

/** Someone's birthday from People: read-only and all day. */
type Birthday = Omit<Occurrence, 'source'> & {
  source: 'birthday';
  personId: string;
  age: number | null;
};
/** Anything that shows on the calendar. */
type Item = Occurrence | Birthday;

type Range = {
  connected: number;
  events: Item[];
  errors: { calendar: string; error: string }[];
};

const HOUR_PX = 48;

type Span = Pick<Occurrence, 'allDay' | 'start' | 'end'>;

/** Minutes from local midnight of `day`, clamped to the day. */
function minutesInto(iso: string, day: string) {
  const m = (new Date(iso).getTime() - parseDate(day).getTime()) / 60_000;
  return Math.max(0, Math.min(1440, Math.round(m)));
}

/** Does an occurrence touch a local day? */
function onDay(o: Span, day: string) {
  if (o.allDay) return o.start <= day && day < o.end;
  const from = parseDate(day).getTime();
  const to = parseDate(addDays(day, 1)).getTime();
  const start = new Date(o.start).getTime();
  // A moment has no length, so it counts from its own minute.
  return Math.max(new Date(o.end).getTime(), start + 1) > from && start < to;
}

/** A timed event with no end time, like "Leave for work at 6". */
const isMoment = (o: Span) => !o.allDay && o.start === o.end;

const clock = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};

const weekStart = (d: string) => addDays(d, -parseDate(d).getDay());

function monthRange(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const last = localDate(new Date(y, m, 0));
  return { from: addDays(first, -6), to: addDays(last, 6) };
}

/** Events, connected calendars, and birthdays between two days (inclusive). */
export function useRange(from: string, to: string) {
  return useQuery({
    queryKey: ['events-range', from, to],
    queryFn: () => api<Range>(`/api/events?from=${from}&to=${to}&birthdays=1`),
    refetchInterval: 10 * 60_000,
  });
}

/** Open an item: your own event's page, the person for a birthday, or a meeting note for a connected calendar's event. */
function useOpen() {
  const nav = useNavigate();
  const act = useAct();
  return async (o: Item) => {
    if (o.source === 'birthday') return nav(`/people/${o.personId}`);
    if (o.source === 'own' && o.eventId) return nav(`/e/${o.eventId}`);
    const r = await act({
      path: '/api/events/note',
      body: { title: o.title, start: o.start, end: o.end, allDay: o.allDay },
    });
    nav(`/notes/${r.id}`);
  };
}

const colorOf = (o: Item) => (o.source === 'birthday' ? 'var(--accent)' : o.color);
const tint = (o: Item) => ({ '--ev': colorOf(o) }) as React.CSSProperties;

/** Month-grid marks: a dot per event in its color, and a cake for birthdays. */
function marksFor(items: Item[], from: string, to: string) {
  const out: DayMarks = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const on = items.filter((o) => onDay(o, d));
    if (!on.length) continue;
    const dots = on.filter((o) => o.source !== 'birthday').map(colorOf);
    out[d] = {
      meetings: dots.length,
      daily: false,
      dots,
      birthday: on.some((o) => o.source === 'birthday'),
    };
  }
  return out;
}

/** "Today", "Tomorrow", or "Tuesday, Dec 8". */
function dayLabel(d: string) {
  const t = today();
  if (d === t) return 'Today';
  if (d === addDays(t, 1)) return 'Tomorrow';
  if (d === addDays(t, -1)) return 'Yesterday';
  return parseDate(d).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

export function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const wide = useMedia('(min-width: 1024px)');
  const nav = useNavigate();
  const t = today();
  const selected = params.get('d') ?? t;
  // The header's +: a sheet with the plain-words line.
  const [adding, setAdding] = useState(false);
  const [addArea, setAddArea] = useState<string | null>(null);
  const quickInput = useRef<HTMLInputElement>(null);
  const startAdding = (area: string | null = null) => {
    setAddArea(area);
    setAdding(true);
    // Focus inside the tap itself, so a phone's keyboard comes up.
    quickInput.current?.focus();
  };
  // /calendar?new=1&area=work (from the plus button) opens the sheet, in that area if one is given. Starting from a
  // person still goes to the full form, which knows how to put them on the event.
  useEffect(() => {
    if (params.get('new') !== '1') return;
    const area = params.get('area');
    const person = params.get('person');
    if (person) {
      nav(`/e/new?date=${selected}${area ? `&area=${encodeURIComponent(area)}` : ''}&person=${encodeURIComponent(person)}`, { replace: true });
      return;
    }
    const next = new URLSearchParams(params);
    next.delete('new');
    next.delete('area');
    setParams(next, { replace: true });
    startAdding(area);
  }, [params, nav, selected]);
  const [ym, setYm] = useState(monthOf(selected));
  useEffect(() => setYm(monthOf(selected)), [selected]);
  const { from, to } = monthRange(ym);
  const { data } = useRange(from, to);
  const select = (d: string | null) => setParams(d && d !== t ? { d } : {}, { replace: true });
  const all = data?.events ?? [];
  const marks = useMemo(() => marksFor(all, from, to), [all, from, to]);

  const newEvent = (date = selected, start?: string) => nav(`/e/new?date=${date}${start ? `&start=${start}` : ''}`);

  return (
    <div className={`page${wide ? ' wide' : ''}`}>
      <PageHeader
        title="Calendar"
        actions={
          <button type="button" className="ph-add" aria-label="New event" onClick={() => startAdding()}>
            <Icon name="plus" size={18} stroke={2.2} />
          </button>
        }
      />
      <EventSheet open={adding} onClose={() => setAdding(false)} inputRef={quickInput} defaultDate={selected} defaultArea={addArea} />
      {!!data?.errors.length && <p className="small faint">Couldn’t refresh {data.errors.map((e) => e.calendar).join(', ')}.</p>}
      {wide ? (
        <div className="calendar-split">
          <aside className="calendar-side">
            <MonthCalendar ym={ym} setYm={setYm} selected={selected} onSelect={(d) => select(d ?? t)} marks={marks} legend={false} />
            {data && !data.connected && (
              <p className="small muted">
                Have a Google or iCloud calendar? <Link to="/settings/calendars">Connect it</Link> to see it here too.
              </p>
            )}
          </aside>
          <Week start={weekStart(selected)} events={all} selected={selected} onSelect={select} onNew={newEvent} />
        </div>
      ) : (
        <PhoneCalendar ym={ym} setYm={setYm} selected={selected} select={select} marks={marks} onNew={newEvent} />
      )}
    </div>
  );
}

/* ---------- Quick add in plain words ---------- */

const shortDay = (d: string) => {
  const t = today();
  if (d === t) return 'Today';
  if (d === addDays(t, 1)) return 'Tomorrow';
  return parseDate(d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
};
const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return clock(h * 60 + m);
};

/** What a chip choice can set. A time of null means all day; a time with no end is a moment. */
type TimeChoice = { start: string; end: string | null } | null;
type Overrides = { date?: string; time?: TimeChoice; area?: string | null };

type Chip = { id: 'date' | 'time' | 'area'; on: boolean; quiet?: boolean; style?: React.CSSProperties; label: React.ReactNode; aria: string };

/**
 * The read-back chips under the quick add line. Each one opens a small menu to change it: anchored under the chip
 * on a computer, and as a panel under the chips on a phone, where the keyboard is up.
 */
function ChipBar({
  chips,
  extra,
  menu,
  setMenu,
  panel,
}: {
  chips: Chip[];
  extra: React.ReactNode;
  menu: Chip['id'] | null;
  setMenu: (m: Chip['id'] | null) => void;
  panel: React.ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const refs = useRef<Partial<Record<Chip['id'], HTMLButtonElement | null>>>({});
  const [left, setLeft] = useState(0);
  useDismiss(menu !== null, () => setMenu(null), wrap);
  useEffect(() => {
    if (menu) setLeft(refs.current[menu]?.offsetLeft ?? 0);
  }, [menu]);
  return (
    <div
      ref={wrap}
      className="chip-bar"
      onKeyDown={(e) => {
        // Escape closes just the menu, not the whole sheet, and goes back to the chip.
        if (e.key === 'Escape' && menu) {
          e.stopPropagation();
          const m = menu;
          setMenu(null);
          refs.current[m]?.focus();
        }
      }}
    >
      <div className="quick-chips" aria-live="polite">
        {chips.map((c) => (
          <button
            key={c.id}
            ref={(el) => {
              refs.current[c.id] = el;
            }}
            type="button"
            className={`quick-chip chip-btn${c.on ? ' on' : ''}${c.quiet ? ' quiet' : ''}${menu === c.id ? ' open' : ''}`}
            style={c.style}
            aria-haspopup="true"
            aria-expanded={menu === c.id}
            aria-label={c.aria}
            onClick={() => setMenu(menu === c.id ? null : c.id)}
          >
            {c.label}
          </button>
        ))}
        {extra}
      </div>
      {menu && panel && (
        <div className="chip-menu" style={{ '--chip-left': `${left}px` } as React.CSSProperties}>
          {panel}
        </div>
      )}
    </div>
  );
}

/** Pick a day: today, tomorrow, the rest of the coming week, or any date. */
function DateMenu({ value, onPick }: { value: string; onPick: (d: string) => void }) {
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i));
  const label = (d: string) => (d === t ? 'Today' : d === addDays(t, 1) ? 'Tomorrow' : parseDate(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
  return (
    <div className="chip-menu-list" role="listbox" aria-label="Date">
      {days.map((d) => (
        <button key={d} type="button" role="option" aria-selected={d === value} className={`quick-tag${d === value ? ' on' : ''}`} onClick={() => onPick(d)}>
          {label(d)}
        </button>
      ))}
      <label className="chip-menu-date">
        <span className="small muted">Pick a date</span>
        <input className="input" type="date" value={value} onChange={(e) => e.target.value && onPick(e.target.value)} />
      </label>
    </div>
  );
}

/** All day, or a start and end time, or a start with no end (a moment), like the full event form. */
function TimeMenu({ value, onChange, onDone }: { value: TimeChoice; onChange: (v: TimeChoice) => void; onDone: () => void }) {
  const [last, setLast] = useState<{ start: string; end: string }>(() => ({ start: value?.start ?? nextHour(), end: value?.end ?? plusHour(value?.start ?? nextHour()) }));
  const allDay = value === null;
  return (
    <div className="chip-menu-time">
      <label className="check-label">
        <input type="checkbox" checked={allDay} onChange={(e) => onChange(e.target.checked ? null : { start: last.start, end: last.end })} /> All day
      </label>
      {!allDay && (
        <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              className="input"
              type="time"
              style={{ width: 'auto' }}
              value={value.start}
              aria-label="Starts"
              onChange={(e) => {
                const start = e.target.value;
                if (!start) return;
                const end = value.end && value.end > start ? value.end : value.end ? plusHour(start) : null;
                setLast({ start, end: end ?? last.end });
                onChange({ start, end });
              }}
            />
            {value.end && (
              <>
                <span className="muted">to</span>
                <input
                  className="input"
                  type="time"
                  style={{ width: 'auto' }}
                  value={value.end}
                  aria-label="Ends"
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setLast({ start: value.start, end: e.target.value });
                    onChange({ start: value.start, end: e.target.value });
                  }}
                />
              </>
            )}
          </div>
          <label className="check-label">
            <input type="checkbox" checked={!value.end} onChange={(e) => onChange({ start: value.start, end: e.target.checked ? null : last.end > value.start ? last.end : plusHour(value.start) })} /> No end time
          </label>
        </>
      )}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn sm" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

type QuickAddProps = {
  /** Whether its sheet is showing; closing it clears what was typed. */
  open: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** Called once an event is added (closes the sheet). */
  onDone: () => void;
  /** The day you're looking at, used when the words don't name one. */
  defaultDate: string;
  /** An area picked before typing (from the plus button), used when the words don't name one. */
  defaultArea?: string | null;
};

/** "Lunch with Pat Friday at noon #family", read as you type and added on Enter. Lives in the new event sheet. */
function QuickAdd({ open: shown, inputRef, onDone, defaultDate, defaultArea }: QuickAddProps) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (!shown) setText('');
  }, [shown]);
  const nav = useNavigate();
  const areas = useAreas();
  const peopleQ = useApi<{ id: string; name: string }[]>('/api/people');
  const act = useAct();
  const ui = useUI();
  const t = today();
  const q = useMemo(
    () =>
      text.trim()
        ? parseQuick(text, {
            today: t,
            areas: areas.areas.map((a) => ({ id: a.id, name: a.name })),
            people: (peopleQ.data ?? []).map((p) => ({
              id: p.id,
              name: p.name,
            })),
          })
        : null,
    [text, t, areas.areas, peopleQ.data],
  );
  const remove = useRemove();
  const input = inputRef;
  // Choices made on the chips win over what the words say, until the words name something new.
  const [ov, setOv] = useState<Overrides>({});
  useEffect(() => {
    if (!shown) setOv({});
  }, [shown]);
  const parsedDate = q?.found.date ? q.date : null;
  const parsedTime = q?.found.time ? `${q.startTime}|${q.endTime}` : null;
  const parsedArea = q?.area ?? null;
  useEffect(() => setOv(({ date: _, ...rest }) => rest), [parsedDate]);
  useEffect(() => setOv(({ time: _, ...rest }) => rest), [parsedTime]);
  useEffect(() => setOv(({ area: _, ...rest }) => rest), [parsedArea]);
  // What the words say, filled in from the day you're on and any area picked first, then any chip choices.
  const date = ov.date ?? parsedDate ?? defaultDate;
  const area = ov.area !== undefined ? ov.area : (parsedArea ?? defaultArea ?? null);
  const time: TimeChoice = ov.time ?? (q?.startTime ? { start: q.startTime, end: q.endTime ?? null } : null);
  const [menu, setMenu] = useState<'date' | 'time' | 'area' | null>(null);
  const backToText = () => {
    setMenu(null);
    requestAnimationFrame(() => input.current?.focus());
  };
  // Typing "#" offers your areas, so nobody has to spell one exactly.
  const [tag, setTag] = useState<{ at: number; query: string } | null>(null);
  const [pick, setPick] = useState(0);
  const readTag = (value: string, caret: number | null) => {
    const before = value.slice(0, caret ?? value.length);
    const m = before.match(/(?:^|\s)#([\p{L}\p{N}_-]*)$/u);
    setTag(m ? { at: before.length - m[1].length - 1, query: m[1] } : null);
    setPick(0);
  };
  const squash = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const matches = useMemo(() => {
    if (!tag) return [];
    const k = squash(tag.query);
    const list = areas.areas.filter((a) => squash(a.name).includes(k));
    return [...list.filter((a) => squash(a.name).startsWith(k)), ...list.filter((a) => !squash(a.name).startsWith(k))];
  }, [tag, areas.areas]);
  const choose = (a: { name: string }) => {
    if (!tag) return;
    const word = `#${a.name.replace(/\s+/g, '')} `;
    const end = tag.at + 1 + tag.query.length;
    const next = `${text.slice(0, tag.at)}${word}${text.slice(end).replace(/^\s+/, '')}`;
    setText(next);
    setTag(null);
    const caret = tag.at + word.length;
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(caret, caret);
    });
  };
  const open = tag !== null && matches.length > 0;

  const submit = () => {
    if (!q?.title) return;
    // It shows on the calendar right away; the save happens in the background.
    const id = newId();
    setText('');
    act({
      path: '/api/events',
      body: {
        id,
        title: q.title,
        date,
        startTime: time?.start ?? null,
        endTime: time?.end ?? null,
        area,
        personIds: q.people.map((p) => p.id),
      },
    }).catch((e) => ui.toast((e as Error).message));
    const when = `${date === t ? 'today' : date === addDays(t, 1) ? 'tomorrow' : parseDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}${time ? ` at ${hm(time.start)}` : ''}`;
    ui.toast(`Added ${q.title}, ${when}`, {
      label: 'Undo',
      run: () => void remove(`/api/events/${id}`, id, 'Removed').catch(() => {}),
    });
    onDone();
  };
  /** The full form, carrying over whatever the words said so far. */
  const more = () => {
    const p = new URLSearchParams({ date });
    if (q?.title) p.set('title', q.title);
    if (time) {
      p.set('start', time.start);
      if (time.end) p.set('end', time.end);
      else p.set('noEnd', '1');
    } else if (q) p.set('allDay', '1');
    if (area) p.set('area', area);
    onDone();
    nav(`/e/new?${p}`);
  };

  return (
    <div className="quick-add">
      <label className="quick-field">
        <Icon name="plus" size={18} className="faint" />
        <input
          ref={input}
          className="quick-input"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            readTag(e.target.value, e.target.selectionStart);
          }}
          onSelect={(e) => readTag(e.currentTarget.value, e.currentTarget.selectionStart)}
          onBlur={() => setTag(null)}
          role="combobox"
          aria-expanded={open}
          aria-controls="quick-tags"
          aria-activedescendant={open ? `quick-tag-${pick}` : undefined}
          onKeyDown={(e) => {
            if (open) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setPick((i) => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                choose(matches[Math.min(pick, matches.length - 1)]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setTag(null);
                return;
              }
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
            if (e.key === 'Escape') setText('');
          }}
          placeholder="Lunch with Pat Friday at noon #family"
          aria-label="Add an event in plain words"
          enterKeyHint="done"
          autoComplete="off"
        />
        {q?.title && (
          <button type="button" className="btn sm" onClick={() => submit()}>
            Add
          </button>
        )}
      </label>
      {open && (
        <ul className="quick-tags" id="quick-tags" role="listbox" aria-label="Areas">
          {matches.map((a, i) => (
            <li key={a.id} id={`quick-tag-${i}`} role="option" aria-selected={i === pick}>
              <button
                type="button"
                className={`quick-tag${i === pick ? ' on' : ''}`}
                style={{ '--ev': areas.color(a.id) } as React.CSSProperties}
                // Keep the keyboard up: pick on press, before the field loses focus.
                onPointerDown={(e) => {
                  e.preventDefault();
                  choose(a);
                }}
                onMouseEnter={() => setPick(i)}
                tabIndex={-1}
              >
                <i className="quick-dot" /> {a.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {q && !open && (
        <ChipBar
          menu={menu}
          setMenu={setMenu}
          chips={[
            {
              id: 'date',
              on: !!parsedDate || ov.date !== undefined || date !== t,
              label: (
                <>
                  <Icon name="calendar" size={13} /> {shortDay(date)}
                </>
              ),
              aria: `Date: ${shortDay(date)}. Change it`,
            },
            {
              id: 'time',
              on: !!parsedTime || ov.time !== undefined,
              label: (
                <>
                  <Icon name="clock" size={13} /> {time ? (time.end ? `${hm(time.start)} to ${hm(time.end)}` : `${hm(time.start)}, no end`) : 'All day'}
                </>
              ),
              aria: `Time: ${time ? hm(time.start) : 'all day'}. Change it`,
            },
            area
              ? {
                  id: 'area',
                  on: true,
                  style: { '--ev': areas.color(area) } as React.CSSProperties,
                  label: (
                    <>
                      <i className="quick-dot" /> {areas.name(area)}
                    </>
                  ),
                  aria: `Area: ${areas.name(area)}. Change it`,
                }
              : { id: 'area', on: false, quiet: true, label: <>+ Area</>, aria: 'Add an area' },
          ]}
          extra={
            <>
              {q.people.map((p) => (
                <span key={p.id} className="quick-chip on">
                  <Icon name="people" size={13} /> {p.name}
                </span>
              ))}
              {!q.title && <span className="quick-chip warn">Add a name for it</span>}
            </>
          }
          panel={
            menu === 'date' ? (
              <DateMenu
                value={date}
                onPick={(d) => {
                  setOv((o) => ({ ...o, date: d }));
                  backToText();
                }}
              />
            ) : menu === 'time' ? (
              <TimeMenu value={time} onChange={(v) => setOv((o) => ({ ...o, time: v }))} onDone={backToText} />
            ) : menu === 'area' ? (
              <div className="chip-menu-list" role="listbox" aria-label="Area">
                {areas.areas.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="option"
                    aria-selected={a.id === area}
                    className={`quick-tag${a.id === area ? ' on' : ''}`}
                    style={{ '--ev': areas.color(a.id) } as React.CSSProperties}
                    onClick={() => {
                      setOv((o) => ({ ...o, area: a.id }));
                      backToText();
                    }}
                  >
                    <i className="quick-dot" /> {a.name}
                  </button>
                ))}
                <button
                  type="button"
                  role="option"
                  aria-selected={!area}
                  className={`quick-tag${!area ? ' on' : ''}`}
                  onClick={() => {
                    setOv((o) => ({ ...o, area: null }));
                    backToText();
                  }}
                >
                  No area
                </button>
              </div>
            ) : null
          }
        />
      )}
      <div className="quick-foot">
        <button type="button" className="quick-more" onClick={more}>
          More options <Icon name="chevronRight" size={13} />
        </button>
      </div>
    </div>
  );
}

/**
 * The header's + opens this. On a phone it's a bottom sheet that stays mounted, so the keyboard comes up on the
 * same tap; on a computer it's a small centered panel.
 */
function EventSheet({ open, onClose, inputRef, defaultDate, defaultArea }: { onClose: () => void } & Omit<QuickAddProps, 'onDone'>) {
  const mobile = useIsMobile();
  const [lift, setLift] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  useDismiss(open, onClose);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !open || !mobile) return setLift(0);
    const on = () => setLift(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    on();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
    };
  }, [open, mobile]);
  useEffect(() => {
    if (open && !mobile) inputRef.current?.focus();
  }, [open, mobile, inputRef]);
  const done = () => {
    onClose();
    if (mobile) (document.activeElement as HTMLElement | null)?.blur();
  };
  const body = <QuickAdd open={open} inputRef={inputRef} onDone={done} defaultDate={defaultDate} defaultArea={defaultArea} />;
  if (mobile)
    return (
      <>
        {open && <div className="scrim" onClick={onClose} />}
        <div className={`sheet-capture event-sheet${open ? ' open' : ''}`} style={{ bottom: lift, paddingBottom: lift ? 12 : undefined }} aria-hidden={!open}>
          <p className="event-sheet-title">New event</p>
          {body}
        </div>
      </>
    );
  if (!open) return null;
  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className="palette event-sheet" role="dialog" aria-label="New event" style={{ padding: 16 }}>
        <p className="event-sheet-title">New event</p>
        {body}
      </div>
    </div>
  );
}

/* ---------- Phone: month grid, then a continuous agenda ---------- */

/** Days per agenda request. */
const CHUNK = 14;
/** How far ahead the agenda will load, in chunks (about a year). */
const MAX_CHUNKS = 26;

function PhoneCalendar({
  ym,
  setYm,
  selected,
  select,
  marks,
  onNew,
}: {
  ym: string;
  setYm: (ym: string) => void;
  selected: string;
  select: (d: string | null) => void;
  marks: DayMarks;
  onNew: (date: string) => void;
}) {
  const t = today();
  const gridRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [topDay, setTopDay] = useState(selected);
  useEffect(() => setTopDay(selected), [selected]);

  // Past the month grid, a one-week strip takes its place, following the day at the top of the agenda.
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const grid = gridRef.current;
      const feed = feedRef.current;
      if (!grid || !feed) return;
      // The strip is always laid out (just hidden), so its bottom is where the grid counts as gone.
      const stripBottom = stripRef.current?.getBoundingClientRect().bottom ?? 0;
      setCollapsed(grid.getBoundingClientRect().bottom < stripBottom);
      const line = stripBottom + 40;
      let top = selected;
      for (const h of feed.querySelectorAll<HTMLElement>('[data-day]')) {
        if (h.getBoundingClientRect().top <= line) top = h.dataset.day!;
        else break;
      }
      setTopDay(top);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    measure();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [selected]);

  /** Restart the agenda at a day; from the week strip, also bring the agenda's top up under the strip. */
  const jump = (d: string, scroll: boolean) => {
    select(d);
    if (!scroll) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const feed = feedRef.current;
        if (!feed) return;
        const under = stripRef.current?.getBoundingClientRect().bottom ?? 0;
        window.scrollTo({
          top: feed.getBoundingClientRect().top + window.scrollY - under - 4,
          behavior: 'smooth',
        });
      }),
    );
  };

  return (
    <div className={`cal-phone${collapsed ? ' collapsed' : ''}`}>
      <div ref={gridRef}>
        <MonthCalendar ym={ym} setYm={setYm} selected={selected === t ? null : selected} onSelect={(d) => jump(d ?? t, false)} marks={marks} legend={false} />
      </div>
      <WeekStrip ref={stripRef} show={collapsed} day={topDay} selected={selected} onPick={(d) => jump(d, true)} />
      <div ref={feedRef}>
        <AgendaFeed start={selected} onNew={onNew} />
      </div>
    </div>
  );
}

/** The week of the day at the top of the agenda, pinned under the header once the month grid scrolls away. */
function WeekStrip({
  show,
  day,
  selected,
  onPick,
  ref,
}: {
  show: boolean;
  day: string;
  selected: string;
  onPick: (d: string) => void;
  ref: React.Ref<HTMLDivElement>;
}) {
  const start = weekStart(day);
  const end = addDays(start, 6);
  const { data } = useRange(start, end);
  const marks = useMemo(() => marksFor(data?.events ?? [], start, end), [data, start, end]);
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <div ref={ref} className={`week-strip${show ? ' show' : ''}`} aria-hidden={!show} inert={!show}>
      <span className="week-strip-month">
        {parseDate(day).toLocaleDateString(undefined, {
          month: 'long',
          year: 'numeric',
        })}
      </span>
      <div className="week-strip-days">
        {days.map((d) => {
          const m = marks[d];
          return (
            <button
              key={d}
              className={`week-strip-day${d === t ? ' today' : ''}${d === day ? ' top' : ''}${d === selected ? ' sel' : ''}`}
              onClick={() => onPick(d)}
              aria-label={parseDate(d).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
              })}
            >
              <span className="dow">
                {parseDate(d).toLocaleDateString(undefined, {
                  weekday: 'narrow',
                })}
              </span>
              <span className="num">{parseDate(d).getDate()}</span>
              <span className="cal-dots" aria-hidden="true">
                {m?.birthday && <Icon name="cake" size={9} className="cal-cake" />}
                {m?.dots?.slice(0, 3).map((c, k) => (
                  <i key={k} className="dot-ev" style={{ background: c }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** From a day forward, two weeks at a time, loading more as you scroll. */
function AgendaFeed({ start, onNew }: { start: string; onNew: (date: string) => void }) {
  const [chunks, setChunks] = useState(2);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => setChunks(2), [start]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setChunks((c) => Math.min(MAX_CHUNKS, c + 1));
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [start]);
  return (
    <section className="section feed" aria-label="Agenda">
      {Array.from({ length: chunks }, (_, i) => (
        <AgendaChunk key={`${start}:${i}`} from={addDays(start, i * CHUNK)} to={addDays(start, i * CHUNK + CHUNK - 1)} start={start} onNew={onNew} />
      ))}
      <div ref={sentinel} className="feed-end" aria-hidden="true" />
      {chunks >= MAX_CHUNKS && <p className="small faint">That’s a year out. Pick a later month above to keep going.</p>}
    </section>
  );
}

/** One stretch of the agenda: only days with something on, plus today and the day you picked. */
function AgendaChunk({ from, to, start, onNew }: { from: string; to: string; start: string; onNew: (date: string) => void }) {
  const { data } = useRange(from, to);
  const t = today();
  if (!data) return from === start ? <p className="small faint feed-loading">Loading your calendar…</p> : null;
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return (
    <>
      {days.map((d) => {
        const items = data.events.filter((o) => onDay(o, d));
        if (!items.length && d !== t && d !== start) return null;
        return <AgendaDay key={d} day={d} items={items} onNew={onNew} />;
      })}
    </>
  );
}

function AgendaDay({ day, items, onNew }: { day: string; items: Item[]; onNew: (date: string) => void }) {
  const open = useOpen();
  const label = dayLabel(day);
  const date = parseDate(day).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
  return (
    <div className="feed-day">
      <h2 className="feed-head" data-day={day}>
        <span>
          {label}
          {(label === 'Today' || label === 'Tomorrow' || label === 'Yesterday') && <span className="feed-date"> · {date}</span>}
        </span>
        <button className="icon-btn feed-add" aria-label={`New event, ${label}`} onClick={() => onNew(day)}>
          <Icon name="plus" size={16} />
        </button>
      </h2>
      {items.length ? (
        <ul className="rows agenda">
          {items.map((o) => (
            <li key={o.id}>
              <button
                className={`row agenda-row${o.source === 'birthday' ? ' birthday' : ''}${isMoment(o) ? ' moment' : ''}`}
                style={tint(o)}
                onClick={() => void open(o)}
              >
                <span className="agenda-bar" aria-hidden="true" />
                <span className="agenda-time">
                  {o.source === 'birthday' ? (
                    <Icon name="cake" size={16} />
                  ) : o.allDay ? (
                    'All day'
                  ) : (
                    <>
                      {clock(minutesInto(o.start, day))}
                      {!isMoment(o) && <span className="faint">{clock(minutesInto(o.end, day) === 1440 ? 1439 : minutesInto(o.end, day))}</span>}
                    </>
                  )}
                </span>
                <span className="agenda-main">
                  <span className="agenda-title">{o.title}</span>
                  {o.source === 'birthday' ? (
                    <span className="small muted">Birthday</span>
                  ) : (
                    (o.location || o.people.length > 0 || o.source === 'calendar') && (
                      <span className="small muted">
                        {[o.people.map((p) => p.name).join(', '), o.location, o.source === 'calendar' ? o.calendar : ''].filter(Boolean).join(' · ')}
                      </span>
                    )
                  )}
                </span>
                {o.recurrence && <Icon name="repeat" size={14} className="faint" />}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty feed-empty">Nothing planned. A wide open day.</p>
      )}
    </div>
  );
}

/** Lay out a day's timed events in side-by-side columns where they overlap. */
function lanes(items: { key: string; start: number; end: number }[]) {
  const out = new Map<string, { col: number; cols: number }>();
  let cluster: typeof items = [];
  let clusterEnd = -1;
  const flush = () => {
    const ends: number[] = [];
    const cols = new Map<string, number>();
    for (const s of cluster) {
      let c = ends.findIndex((e) => e <= s.start);
      if (c < 0) c = ends.length;
      ends[c] = s.end;
      cols.set(s.key, c);
    }
    for (const s of cluster) out.set(s.key, { col: cols.get(s.key)!, cols: ends.length });
    cluster = [];
  };
  for (const s of [...items].sort((a, b) => a.start - b.start)) {
    if (cluster.length && s.start >= clusterEnd) flush();
    cluster.push(s);
    clusterEnd = Math.max(clusterEnd, s.end);
  }
  if (cluster.length) flush();
  return out;
}

/** Desktop: seven days side by side on an hour grid. */
function Week({
  start,
  events,
  selected,
  onSelect,
  onNew,
}: {
  start: string;
  events: Item[];
  selected: string;
  onSelect: (d: string) => void;
  onNew: (date: string, start?: string) => void;
}) {
  const open = useOpen();
  const now = useNow();
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const perDay = days.map((d) => {
    const on = events.filter((o) => onDay(o, d));
    const timed = on
      .filter((o) => !o.allDay)
      .map((o) => {
        const s = minutesInto(o.start, d);
        return {
          o,
          key: o.id,
          start: s,
          end: Math.max(s + 20, minutesInto(o.end, d)),
        };
      });
    return {
      d,
      allDay: on.filter((o) => o.allDay),
      timed,
      lanes: lanes(timed),
    };
  });
  const allTimed = perDay.flatMap((p) => p.timed);
  const first = Math.min(7, ...allTimed.map((s) => Math.floor(s.start / 60)));
  const last = Math.max(20, ...allTimed.map((s) => Math.ceil(s.end / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const range = `${parseDate(days[0]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} to ${parseDate(days[6]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

  return (
    <section className="week" aria-label={`Week of ${range}`}>
      <div className="week-nav">
        <button className="icon-btn" aria-label="Previous week" onClick={() => onSelect(addDays(selected, -7))}>
          <Icon name="chevronLeft" size={18} />
        </button>
        <span className="week-range">{range}</span>
        <button className="icon-btn" aria-label="Next week" onClick={() => onSelect(addDays(selected, 7))}>
          <Icon name="chevronRight" size={18} />
        </button>
      </div>
      <div className="week-head">
        <span />
        {days.map((d) => (
          <button key={d} className={`week-day${d === t ? ' today' : ''}${d === selected ? ' sel' : ''}`} onClick={() => onSelect(d)}>
            <span className="dow">{parseDate(d).toLocaleDateString(undefined, { weekday: 'short' })}</span>
            <span className="num">{parseDate(d).getDate()}</span>
          </button>
        ))}
      </div>
      {perDay.some((p) => p.allDay.length) && (
        <div className="week-allday">
          <span className="week-gutter small faint">All day</span>
          {perDay.map((p) => (
            <div key={p.d} className="week-allday-cell">
              {p.allDay.map((o) => (
                <button
                  key={o.id}
                  className={`event-chip cal${o.source === 'birthday' ? ' birthday' : ''}`}
                  style={tint(o)}
                  onClick={() => void open(o)}
                  title={o.title}
                >
                  {o.source === 'birthday' && <Icon name="cake" size={12} />}
                  {o.title}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="week-grid" style={{ height: hours.length * HOUR_PX }}>
        <div className="week-hours">
          {hours.map((h) => (
            <span key={h} style={{ height: HOUR_PX }}>
              {clock(h * 60)}
            </span>
          ))}
        </div>
        {perDay.map((p) => (
          <div key={p.d} className={`week-col${p.d === t ? ' today' : ''}`}>
            {hours.map((h) => (
              <button
                key={h}
                className="week-slot"
                style={{ height: HOUR_PX }}
                aria-label={`New event ${parseDate(p.d).toLocaleDateString(undefined, { weekday: 'long' })} at ${clock(h * 60)}`}
                onClick={() => onNew(p.d, `${String(h).padStart(2, '0')}:00`)}
              />
            ))}
            {p.timed.map((s) => {
              const { col, cols } = p.lanes.get(s.key)!;
              const top = ((s.start - first * 60) / 60) * HOUR_PX + 1;
              const height = Math.max(20, ((s.end - s.start) / 60) * HOUR_PX - 2);
              return (
                <button
                  key={s.key}
                  className="event cal week-event"
                  style={{
                    ...tint(s.o),
                    top,
                    height,
                    left: `calc(${(col / cols) * 100}% + 2px)`,
                    width: `calc(${100 / cols}% - 4px)`,
                    right: 'auto',
                  }}
                  title={[s.o.title, s.o.source === 'calendar' ? s.o.calendar : '', s.o.location].filter(Boolean).join(' · ')}
                  onClick={() => void open(s.o)}
                >
                  <b>{s.o.title}</b>
                  {height > 34 && <span className="t">{clock(s.start)}</span>}
                </button>
              );
            })}
            {p.d === t && nowMin >= first * 60 && nowMin <= last * 60 && (
              <div
                className="now-line"
                style={{
                  top: ((nowMin - first * 60) / 60) * HOUR_PX - 4,
                  left: 0,
                }}
                aria-hidden="true"
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------- One event ---------- */

const REPEATS: { value: string; label: string }[] = [
  { value: '', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Every week' },
  { value: 'every:2:weeks', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Every month' },
  { value: 'yearly', label: 'Every year' },
];

const plusHour = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  // An hour later, but never past the end of the day.
  return h >= 23 ? '23:59' : `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

function nextHour() {
  const d = new Date();
  return `${String(Math.min(23, d.getHours() + 1)).padStart(2, '0')}:00`;
}

export function EventPage() {
  const { id } = useParams();
  return id === 'new' ? <NewEvent /> : <EditEvent id={id!} />;
}

function NewEvent() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const act = useAct();
  const ui = useUI();
  const areas = useAreas();
  const start0 = params.get('start') ?? nextHour();
  const personId = params.get('person');
  const { data: withPerson } = useApi<{ person: { name: string } }>(personId ? `/api/people/${personId}` : null);
  const [f, setF] = useState({
    title: params.get('title') ?? '',
    date: params.get('date') ?? today(),
    allDay: params.get('allDay') === '1',
    startTime: start0,
    endTime: params.get('end') ?? plusHour(start0),
    /** A moment, like "Leave for work": a start time and no end. */
    noEnd: params.get('noEnd') === '1',
    recurrence: '',
    area: params.get('area') ?? '',
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = () => {
    if (!f.title.trim()) return;
    const id = newId();
    {
      act({
        path: '/api/events',
        body: {
          id,
          title: f.title.trim(),
          date: f.date,
          startTime: f.allDay ? null : f.startTime,
          endTime: f.allDay || f.noEnd ? null : f.endTime,
          recurrence: f.recurrence || null,
          area: f.area || null,
          // Started from a person's page: they're on it from the start.
          ...(params.get('person') ? { personIds: [params.get('person')] } : {}),
        },
      }).catch((e) => ui.toast((e as Error).message || 'Couldn’t save that event. Try again.'));
      // The event's page opens at once; it loads as soon as the save lands.
      nav(`/e/${id}`, { replace: true });
    }
  };
  return (
    <div className="page narrow">
      <PageHeader
        back={{
          to: `/calendar${f.date !== today() ? `?d=${f.date}` : ''}`,
          label: 'Calendar',
        }}
        title="New event"
      />
      <form
        className="event-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className="input event-title"
          autoFocus
          value={f.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="What’s happening"
          aria-label="Title"
        />
        {withPerson && <p className="small muted">With {withPerson.person.name}</p>}
        <div className="field-row">
          <input
            className="input"
            type="date"
            style={{ width: 'auto' }}
            value={f.date}
            onChange={(e) => e.target.value && set({ date: e.target.value })}
            aria-label="Date"
          />
          {!f.allDay && (
            <>
              <input
                className="input"
                type="time"
                style={{ width: 'auto' }}
                value={f.startTime}
                onChange={(e) =>
                  e.target.value &&
                  set({
                    startTime: e.target.value,
                    endTime: f.endTime > e.target.value ? f.endTime : plusHour(e.target.value),
                  })
                }
                aria-label="Starts"
              />
              {!f.noEnd && (
                <>
                  <span className="muted">to</span>
                  <input
                    className="input"
                    type="time"
                    style={{ width: 'auto' }}
                    value={f.endTime}
                    onChange={(e) => e.target.value && set({ endTime: e.target.value })}
                    aria-label="Ends"
                  />
                </>
              )}
            </>
          )}
          {!f.allDay && (
            <label className="check-label">
              <input type="checkbox" checked={f.noEnd} onChange={(e) => set({ noEnd: e.target.checked })} /> No end time
            </label>
          )}
          <label className="check-label">
            <input type="checkbox" checked={f.allDay} onChange={(e) => set({ allDay: e.target.checked })} /> All day
          </label>
        </div>
        <div className="field-row">
          <select className="select" style={{ width: 'auto' }} value={f.recurrence} onChange={(e) => set({ recurrence: e.target.value })} aria-label="Repeat">
            {REPEATS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <select className="select" style={{ width: 'auto' }} value={f.area} onChange={(e) => set({ area: e.target.value })} aria-label="Area">
            <option value="">No area</option>
            {areas.areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <button className="btn primary" type="submit" disabled={!f.title.trim()}>
            Add event
          </button>
        </div>
      </form>
    </div>
  );
}

function EditEvent({ id }: { id: string }) {
  const { data } = useApi<EventDetail>(`/api/events/${id}`);
  const act = useAct();
  const remove = useRemove();
  const nav = useNavigate();
  const ui = useUI();
  const areas = useAreas();
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [multi, setMulti] = useState(false);
  useEffect(() => setTitle(data?.event.title ?? ''), [data?.event.title]);
  useEffect(() => setLocation(data?.event.location ?? ''), [data?.event.location]);
  if (!data) return null;
  const e = data.event;
  const save = (body: Record<string, unknown>) =>
    act({ path: `/api/events/${e.id}`, method: 'PATCH', body }).catch((err: Error) => ui.toast(err.message || 'Couldn’t save that change. Try again.'));
  const allDay = !e.startTime;
  const showEnd = multi || !!e.endDate;
  const back = `/calendar${e.date !== today() ? `?d=${e.date}` : ''}`;
  const color = areas.get(e.area)?.color;

  return (
    <div className="page narrow">
      <div className="head-group">
        <PageHeader
          back={{ to: back, label: 'Calendar' }}
          title={
            <input
              className="title-input"
              value={title}
              placeholder="Event name"
              aria-label="Title"
              onChange={(x) => setTitle(x.target.value)}
              onBlur={() => title.trim() && title !== e.title && save({ title: title.trim() })}
              onKeyDown={(x) => x.key === 'Enter' && (x.target as HTMLInputElement).blur()}
            />
          }
        />
        <div className="field-row">
          {color && <span className="ev-dot" style={{ background: color }} aria-hidden="true" />}
          <input
            className="input"
            type="date"
            style={{ width: 'auto' }}
            value={e.date}
            onChange={(x) => x.target.value && save({ date: x.target.value })}
            aria-label="Date"
          />
          {!allDay && (
            <>
              <input
                className="input"
                type="time"
                style={{ width: 'auto' }}
                value={e.startTime ?? ''}
                onChange={(x) => x.target.value && save({ startTime: x.target.value })}
                aria-label="Starts"
              />
              {e.endTime && (
                <>
                  <span className="muted">to</span>
                  <input
                    className="input"
                    type="time"
                    style={{ width: 'auto' }}
                    value={e.endTime}
                    onChange={(x) => save({ endTime: x.target.value || null })}
                    aria-label="Ends"
                  />
                </>
              )}
            </>
          )}
          {!allDay && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={!e.endTime}
                onChange={(x) =>
                  save({
                    endTime: x.target.checked ? null : plusHour(e.startTime ?? '09:00'),
                  })
                }
              />{' '}
              No end time
            </label>
          )}
          <label className="check-label">
            <input type="checkbox" checked={allDay} onChange={(x) => save(x.target.checked ? { startTime: null } : { startTime: '09:00', endTime: '10:00' })} />{' '}
            All day
          </label>
        </div>
        <div className="field-row">
          {showEnd ? (
            <>
              <span className="muted small">Through</span>
              <input
                className="input"
                type="date"
                style={{ width: 'auto' }}
                min={addDays(e.date, 1)}
                value={e.endDate ?? ''}
                onChange={(x) => save({ endDate: x.target.value || null })}
                aria-label="Last day"
              />
              <button
                className="btn ghost sm"
                onClick={() => {
                  setMulti(false);
                  if (e.endDate) void save({ endDate: null });
                }}
              >
                One day
              </button>
            </>
          ) : (
            <button className="btn ghost sm" onClick={() => setMulti(true)}>
              Runs more than one day
            </button>
          )}
        </div>
        <div className="field-row">
          <Icon name="repeat" size={16} className="faint" />
          <select
            className="select"
            style={{ width: 'auto' }}
            value={e.recurrence ?? ''}
            onChange={(x) => save({ recurrence: x.target.value || null })}
            aria-label="Repeat"
          >
            {!REPEATS.some((r) => r.value === (e.recurrence ?? '')) && <option value={e.recurrence ?? ''}>{e.repeat}</option>}
            {REPEATS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          {e.recurrence && (
            <>
              <span className="muted small">until</span>
              <input
                className="input"
                type="date"
                style={{ width: 'auto' }}
                min={e.date}
                value={e.until ?? ''}
                onChange={(x) => save({ until: x.target.value || null })}
                aria-label="Repeat until"
              />
            </>
          )}
        </div>
        <div className="field-row">
          <Icon name="pin" size={16} className="faint" />
          <input
            className="input"
            style={{ flex: 1, minWidth: 180 }}
            value={location}
            placeholder="Add a place"
            aria-label="Location"
            onChange={(x) => setLocation(x.target.value)}
            onBlur={() => location !== (e.location ?? '') && save({ location: location.trim() || null })}
            onKeyDown={(x) => x.key === 'Enter' && (x.target as HTMLInputElement).blur()}
          />
          <select className="select" style={{ width: 'auto' }} value={e.area ?? ''} onChange={(x) => save({ area: x.target.value || null })} aria-label="Area">
            <option value="">No area</option>
            {areas.areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <PeoplePicker selected={data.people} onChange={(ids) => save({ personIds: ids })} />
      </div>

      <NoteEditor
        key={e.id}
        value={e.body}
        onSave={(body) => save({ body })}
        foldKey={`event:${e.id}`}
        placeholder="Agenda, notes, follow-ups"
        minHeight={220}
        area={e.area ?? null}
      />

      {data.backlinks.length > 0 && (
        <section className="section">
          <h2 className="h2">Linked from</h2>
          <ul className="rows">
            {data.backlinks.map((b) => (
              <li key={b.id}>
                <Link to={b.kind === 'daily' ? `/daily/${b.date}` : `/notes/${b.id}`} className="row">
                  <Icon name="notes" size={16} />
                  <span style={{ flex: 1 }}>{b.title || b.date}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div>
        <button
          className="btn ghost danger sm"
          onClick={() => {
            nav(back);
            remove(`/api/events/${e.id}`, e.id, e.recurrence ? 'Event and its repeats deleted' : 'Event deleted').catch(() =>
              ui.toast('Couldn’t delete that event. Try again.'),
            );
          }}
        >
          <Icon name="trash" size={14} /> Delete
        </button>
      </div>
    </div>
  );
}
