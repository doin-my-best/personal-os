import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { type EventDetail, type Occurrence, addDays, api, localDate, parseDate, today, useAct, useApi, useRemove } from '../api';
import { useAreas } from '../areas';
import { Icon } from '../components/Icon';
import { type DayMarks, MonthCalendar, monthOf } from '../components/MonthCalendar';
import { NoteEditor } from '../components/OutlineEditor';
import { PageHeader } from '../components/PageHeader';
import { useNow } from '../components/Schedule';
import { useMedia, useUI } from '../ui';
import { PeoplePicker } from './Notes';

/* Your calendar: your own events first, with connected calendars shown alongside. */

type Range = { connected: number; events: Occurrence[]; errors: { calendar: string; error: string }[] };

const HOUR_PX = 48;

/** Minutes from local midnight of `day`, clamped to the day. */
function minutesInto(iso: string, day: string) {
  const m = (new Date(iso).getTime() - parseDate(day).getTime()) / 60_000;
  return Math.max(0, Math.min(1440, Math.round(m)));
}

/** Does an occurrence touch a local day? */
function onDay(o: Occurrence, day: string) {
  if (o.allDay) return o.start <= day && day < o.end;
  const from = parseDate(day).getTime();
  const to = parseDate(addDays(day, 1)).getTime();
  return new Date(o.end).getTime() > from && new Date(o.start).getTime() < to;
}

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

export function useRange(from: string, to: string) {
  return useQuery({
    queryKey: ['events-range', from, to],
    queryFn: () => api<Range>(`/api/events?from=${from}&to=${to}`),
    refetchInterval: 10 * 60_000,
  });
}

/** Open an occurrence: your own event's page, or a meeting note for a connected calendar's event. */
function useOpen() {
  const nav = useNavigate();
  const act = useAct();
  return async (o: Occurrence) => {
    if (o.source === 'own' && o.eventId) return nav(`/e/${o.eventId}`);
    const r = await act({ path: '/api/events/note', body: { title: o.title, start: o.start, end: o.end, allDay: o.allDay } });
    nav(`/notes/${r.id}`);
  };
}

const tint = (o: Occurrence) => ({ '--ev': o.color }) as React.CSSProperties;

export function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const wide = useMedia('(min-width: 1024px)');
  const nav = useNavigate();
  const t = today();
  const selected = params.get('d') ?? t;
  // /calendar?new=1&area=work (from the plus button) starts a new event, in that area if one is given.
  useEffect(() => {
    if (params.get('new') !== '1') return;
    const area = params.get('area');
    const person = params.get('person');
    nav(`/e/new?date=${selected}${area ? `&area=${encodeURIComponent(area)}` : ''}${person ? `&person=${encodeURIComponent(person)}` : ''}`, { replace: true });
  }, [params, nav, selected]);
  const [ym, setYm] = useState(monthOf(selected));
  useEffect(() => setYm(monthOf(selected)), [selected]);
  const { from, to } = monthRange(ym);
  const { data } = useRange(from, to);
  const select = (d: string | null) => setParams(d && d !== t ? { d } : {}, { replace: true });
  const all = data?.events ?? [];

  const marks = useMemo(() => {
    const out: DayMarks = {};
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const n = all.filter((o) => onDay(o, d)).length;
      if (n) out[d] = { meetings: n, daily: false };
    }
    return out;
  }, [all, from, to]);

  const newEvent = (date = selected, start?: string) => nav(`/e/new?date=${date}${start ? `&start=${start}` : ''}`);

  return (
    <div className={`page${wide ? ' wide' : ''}`}>
      <PageHeader title="Calendar" />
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
        <>
          <MonthCalendar ym={ym} setYm={setYm} selected={selected} onSelect={(d) => select(d ?? t)} marks={marks} legend={false} />
          <Agenda day={selected} events={all.filter((o) => onDay(o, selected))} onNew={() => newEvent()} />
        </>
      )}
    </div>
  );
}

/** Phone: the selected day's events as a list. */
function Agenda({ day, events, onNew }: { day: string; events: Occurrence[]; onNew: () => void }) {
  const open = useOpen();
  const label = parseDate(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <section className="section">
      <h2 className="h2">{day === today() ? `Today, ${label.split(', ').slice(1).join(', ')}` : label}</h2>
      {events.length ? (
        <ul className="rows agenda">
          {events.map((o) => (
            <li key={o.id}>
              <button className="row agenda-row" style={tint(o)} onClick={() => void open(o)}>
                <span className="agenda-bar" aria-hidden="true" />
                <span className="agenda-time">
                  {o.allDay ? 'All day' : clock(minutesInto(o.start, day))}
                  {!o.allDay && <span className="faint"> {clock(minutesInto(o.end, day) === 1440 ? 1439 : minutesInto(o.end, day))}</span>}
                </span>
                <span className="agenda-main">
                  <span className="agenda-title">{o.title}</span>
                  {(o.location || o.people.length > 0 || o.source === 'calendar') && (
                    <span className="small muted">{[o.people.map((p) => p.name).join(', '), o.location, o.source === 'calendar' ? o.calendar : ''].filter(Boolean).join(' · ')}</span>
                  )}
                </span>
                {o.recurrence && <Icon name="repeat" size={14} className="faint" />}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Nothing planned. A wide open day.</p>
      )}
      <button className="add-row" onClick={onNew}>
        <Icon name="plus" size={18} />
        <span className="muted">New event</span>
      </button>
    </section>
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
  events: Occurrence[];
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
        return { o, key: o.id, start: s, end: Math.max(s + 20, minutesInto(o.end, d)) };
      });
    return { d, allDay: on.filter((o) => o.allDay), timed, lanes: lanes(timed) };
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
                <button key={o.id} className="event-chip cal" style={tint(o)} onClick={() => void open(o)} title={o.title}>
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
                  style={{ ...tint(s.o), top, height, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`, right: 'auto' }}
                  title={[s.o.title, s.o.source === 'calendar' ? s.o.calendar : '', s.o.location].filter(Boolean).join(' · ')}
                  onClick={() => void open(s.o)}
                >
                  <b>{s.o.title}</b>
                  {height > 34 && <span className="t">{clock(s.start)}</span>}
                </button>
              );
            })}
            {p.d === t && nowMin >= first * 60 && nowMin <= last * 60 && (
              <div className="now-line" style={{ top: ((nowMin - first * 60) / 60) * HOUR_PX - 4, left: 0 }} aria-hidden="true" />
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
    title: '',
    date: params.get('date') ?? today(),
    allDay: false,
    startTime: start0,
    endTime: plusHour(start0),
    recurrence: '',
    area: params.get('area') ?? '',
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    if (!f.title.trim()) return;
    try {
      const row = await act({
        path: '/api/events',
        body: {
          title: f.title.trim(),
          date: f.date,
          startTime: f.allDay ? null : f.startTime,
          endTime: f.allDay ? null : f.endTime,
          recurrence: f.recurrence || null,
          area: f.area || null,
          // Started from a person's page: they're on it from the start.
          ...(params.get('person') ? { personIds: [params.get('person')] } : {}),
        },
      });
      nav(`/e/${row.id}`, { replace: true });
    } catch (e) {
      ui.toast((e as Error).message || 'Couldn’t save that event. Try again.');
    }
  };
  return (
    <div className="page narrow">
      <PageHeader back={{ to: `/calendar${f.date !== today() ? `?d=${f.date}` : ''}`, label: 'Calendar' }} title="New event" />
      <form
        className="event-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input className="input event-title" autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="What’s happening" aria-label="Title" />
        {withPerson && <p className="small muted">With {withPerson.person.name}</p>}
        <div className="field-row">
          <input className="input" type="date" style={{ width: 'auto' }} value={f.date} onChange={(e) => e.target.value && set({ date: e.target.value })} aria-label="Date" />
          {!f.allDay && (
            <>
              <input
                className="input"
                type="time"
                style={{ width: 'auto' }}
                value={f.startTime}
                onChange={(e) => e.target.value && set({ startTime: e.target.value, endTime: f.endTime > e.target.value ? f.endTime : plusHour(e.target.value) })}
                aria-label="Starts"
              />
              <span className="muted">to</span>
              <input className="input" type="time" style={{ width: 'auto' }} value={f.endTime} onChange={(e) => e.target.value && set({ endTime: e.target.value })} aria-label="Ends" />
            </>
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
          <input className="input" type="date" style={{ width: 'auto' }} value={e.date} onChange={(x) => x.target.value && save({ date: x.target.value })} aria-label="Date" />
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
              <span className="muted">to</span>
              <input
                className="input"
                type="time"
                style={{ width: 'auto' }}
                value={e.endTime ?? ''}
                onChange={(x) => save({ endTime: x.target.value || null })}
                aria-label="Ends"
              />
            </>
          )}
          <label className="check-label">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(x) => save(x.target.checked ? { startTime: null } : { startTime: '09:00', endTime: '10:00' })}
            />{' '}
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
          <select className="select" style={{ width: 'auto' }} value={e.recurrence ?? ''} onChange={(x) => save({ recurrence: x.target.value || null })} aria-label="Repeat">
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

      <NoteEditor key={e.id} value={e.body} onSave={(body) => save({ body })} foldKey={`event:${e.id}`} placeholder="Agenda, notes, follow-ups" minHeight={220} />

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
