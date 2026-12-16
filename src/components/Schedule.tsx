import { fmtMinutes, is24 } from '../lib/clock';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Meeting, api, parseDate, today, useAct } from '../api';
import { AddEventLink, AddEventPanel, type EventDraft, draftFor, howLong } from './AddEvent';
import { Icon } from './Icon';
import { menuProps } from './ContextMenu';
import { useEventMenu } from './EventMenu';

/* The day's schedule: your own events, events from connected calendars, and older meeting notes, as one list of slots. */

export type CalEvent = {
  id: string;
  calendarId: string;
  calendar: string;
  color: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  /** own: your calendar (open it at /e/:eventId); calendar: read from a connected calendar. */
  source?: 'own' | 'calendar';
  eventId?: string | null;
  area?: string | null;
  recurrence?: string | null;
  people?: { id: string; name: string }[];
};
export type DayEvents = { connected: number; events: CalEvent[]; errors: { calendar: string; error: string }[] };

export type Slot = {
  key: string;
  title: string;
  /** Minutes after midnight; null for all-day. */
  start: number | null;
  end: number | null;
  color: string | null;
  location: string | null;
  people: string[];
  noteId: string | null;
  event: CalEvent | null;
};

const toMin = (t: string | null) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function useDayEvents(date: string) {
  return useQuery({ queryKey: ['events', date], queryFn: () => api<DayEvents>(`/api/events?date=${date}`), refetchInterval: 10 * 60_000 });
}

/** Meeting notes and calendar events together. An event that already has its meeting note shows once. */
export function slotsFor(meetings: Meeting[], events: CalEvent[], date: string): Slot[] {
  const midnight = parseDate(date).getTime();
  const minutes = (iso: string) => Math.max(0, Math.min(1440, Math.round((new Date(iso).getTime() - midnight) / 60_000)));
  const slots: Slot[] = meetings.map((m) => {
    const s = toMin(m.startTime);
    return {
      key: m.id,
      title: m.title || 'Meeting',
      start: s,
      end: s === null ? null : (toMin(m.endTime) ?? s + 30),
      color: null,
      location: null,
      people: m.people.map((p) => p.name),
      noteId: m.id,
      event: null,
    };
  });
  for (const e of events) {
    const start = e.allDay ? null : minutes(e.start);
    const twin = e.source !== 'own' && slots.find((s) => s.noteId && s.title.trim().toLowerCase() === e.title.trim().toLowerCase() && s.start === start);
    if (twin) {
      twin.color = e.color;
      twin.location = e.location;
      twin.event = e;
      continue;
    }
    // A multi-day event runs from midnight on its later days and to midnight on its earlier ones.
    slots.push({ key: e.id, title: e.title, start, end: e.allDay ? null : Math.max(minutes(e.end), (start ?? 0) + 15), color: e.color, location: e.location, people: (e.people ?? []).map((p) => p.name), noteId: null, event: e });
  }
  return slots.sort((a, b) => (a.start ?? -1) - (b.start ?? -1));
}

/** Tapping a slot opens its meeting note, making one for a calendar event the first time. */
function useOpenSlot() {
  const nav = useNavigate();
  const act = useAct();
  return async (s: Slot) => {
    if (s.noteId) return nav(`/notes/${s.noteId}`);
    const e = s.event!;
    if (e.source === 'own' && e.eventId) return nav(`/e/${e.eventId}`);
    const r = await act({ path: '/api/events/note', body: { title: e.title, start: e.start, end: e.end, allDay: e.allDay } });
    nav(`/notes/${r.id}`);
  };
}

/** With `suffix` false, no AM or PM (12 hour only), for tight spots. */
export const clock = (min: number, suffix = true) => {
  if (suffix || is24()) return fmtMinutes(min);
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')}`;
};

const tint = (s: Slot) => (s.color ? ({ '--ev': s.color } as React.CSSProperties) : undefined);

function Problems({ data }: { data?: DayEvents }) {
  if (!data?.errors.length) return null;
  return <p className="small faint">Couldn’t refresh {data.errors.map((e) => e.calendar).join(', ')}.</p>;
}

/** Side-by-side columns for events that overlap. */
function columns(timed: Slot[]) {
  const placed = new Map<string, { col: number; cols: number }>();
  let cluster: Slot[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds: number[] = [];
    const cols = new Map<string, number>();
    for (const s of cluster) {
      let c = colEnds.findIndex((end) => end <= s.start!);
      if (c < 0) c = colEnds.length;
      colEnds[c] = s.end!;
      cols.set(s.key, c);
    }
    for (const s of cluster) placed.set(s.key, { col: cols.get(s.key)!, cols: colEnds.length });
    cluster = [];
  };
  for (const s of timed) {
    if (cluster.length && s.start! >= clusterEnd) flush();
    cluster.push(s);
    clusterEnd = Math.max(clusterEnd, s.end!);
  }
  if (cluster.length) flush();
  return placed;
}

/** Desktop: an hour-by-hour timeline. */
export function Schedule({ meetings, date }: { meetings: Meeting[]; date: string }) {
  const nav = useNavigate();
  const open = useOpenSlot();
  const eventMenu = useEventMenu();
  const menu = (s: Slot) => menuProps(() => eventMenu(s, () => void open(s)), `Actions for ${s.title}`);
  const now = useNow();
  const { data } = useDayEvents(date);
  const slots = slotsFor(meetings, data?.events ?? [], date);
  const allDay = slots.filter((s) => s.start === null);
  const timed = slots.filter((s) => s.start !== null);
  const PX = 56;
  const first = Math.min(8, ...timed.map((s) => Math.floor(s.start! / 60)));
  const last = Math.max(18, ...timed.map((s) => Math.ceil(s.end! / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const lanes = columns(timed);
  const [adding, setAdding] = useState<EventDraft | null>(null);
  /** Where the pointer is over open time (snapped to the half hour), for the "+" ghost; null over an event. */
  const [hover, setHover] = useState<number | null>(null);
  const minuteAt = (e: React.MouseEvent<HTMLDivElement>) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    return Math.max(first * 60, Math.min(last * 60 - 30, first * 60 + Math.floor((y / PX) * 2) * 30));
  };
  const busy = (m: number) => timed.some((s) => s.start! < m + 30 && s.end! > m);
  /** The open stretch a tap lands in: from there to the next event, or to the end of the timeline. */
  const gapFrom = (m: number) => {
    const next = timed.filter((s) => s.start! >= m + 1).map((s) => s.start!);
    return draftFor(m, Math.max(m + 15, Math.min(last * 60, ...next)));
  };

  return (
    <section className="section">
      <div className="ag-head" style={{ marginBottom: 14 }}>
        <h2 className="h2">Schedule</h2>
        {!adding && <AddEventLink onClick={() => setAdding('blank')} />}
      </div>
      {adding && <AddEventPanel date={date} draft={adding} onClose={() => setAdding(null)} />}
      <Problems data={data} />
      {allDay.length > 0 && (
        <div className="allday">
          <span className="allday-label">All day</span>
          {allDay.map((s) => (
            <button key={s.key} {...menu(s)} className={`event-chip${s.color ? ' cal' : ''}`} style={tint(s)} onClick={() => void open(s)}>
              {s.title}
            </button>
          ))}
        </div>
      )}
      <div
        className="timeline"
        style={{ height: hours.length * PX }}
        onMouseMove={(e) => {
          if ((e.target as HTMLElement).closest('.event')) return setHover(null);
          const m = minuteAt(e);
          setHover(busy(m) ? null : m);
        }}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          // A tap on open time starts an event there, with the times filled in.
          if ((e.target as HTMLElement).closest('.event')) return;
          const m = minuteAt(e);
          if (!busy(m)) setAdding(gapFrom(m));
        }}
      >
        {hover !== null && (
          <div className="tl-ghost" style={{ top: ((hover - first * 60) / 60) * PX + 1, height: PX / 2 - 2 }} aria-hidden="true">
            <Icon name="plus" size={12} /> {clock(hover)}
          </div>
        )}
        {hours.map((h) => (
          <div className="hour" key={h}>
            <span>{clock(h * 60).replace(':00', '')}</span>
            <i />
          </div>
        ))}
        {timed.map((s) => {
          const top = ((s.start! - first * 60) / 60) * PX + 1;
          const height = Math.max(24, ((s.end! - s.start!) / 60) * PX - 2);
          const { col, cols } = lanes.get(s.key)!;
          return (
            <button
              key={s.key}
              {...menu(s)}
              className={`event${s.color ? ' cal' : ''}${height < 34 ? ' short' : ''}`}
              title={[s.title, s.event?.calendar, s.location].filter(Boolean).join(' · ')}
              style={{
                ...tint(s),
                top,
                height,
                left: `calc(62px + (100% - 62px) * ${col / cols})`,
                width: `calc((100% - 62px) / ${cols} - ${cols > 1 ? 3 : 0}px)`,
                right: 'auto',
              }}
              onClick={() => void open(s)}
            >
              {/* The name, then when it starts and ends (a short block keeps just the start). */}
              <b>{s.title}</b> <span className="t">{height < 34 ? clock(s.start!) : `${clock(s.start!)} to ${clock(s.end!)}`}</span>
            </button>
          );
        })}
        {date === today() && nowMin >= first * 60 && nowMin <= last * 60 && (
          <div className="now-line" style={{ top: ((nowMin - first * 60) / 60) * PX - 4 }} aria-hidden="true" />
        )}
      </div>
    </section>
  );
}

/** Phone: the next event in full, then the rest of today's in a short list. */
export function UpNext({ meetings, date }: { meetings: Meeting[]; date: string }) {
  const open = useOpenSlot();
  const now = useNow();
  const { data } = useDayEvents(date);
  const slots = slotsFor(meetings, data?.events ?? [], date);
  const nowMin = date === today() ? now.getHours() * 60 + now.getMinutes() : -1;
  const allDay = slots.filter((s) => s.start === null);
  const upcoming = slots.filter((s) => s.start !== null && s.end! > nowMin);
  const past = slots.filter((s) => s.start !== null && s.end! <= nowMin);
  const [next, ...later] = upcoming;
  const [adding, setAdding] = useState<EventDraft | null>(null);
  // Finished events stay findable, faded: open on their own once the day's calendar is over, a tap away before that.
  const [showPast, setShowPast] = useState(false);
  const pastOpen = showPast || !next;
  /** Open time between one event and the next, when there's half an hour or more of it. */
  const gapBefore = (i: number) => {
    const prevEnd = Math.max(nowMin, ...upcoming.slice(0, i + 1).map((s) => s.end!));
    const start = later[i].start!;
    return start - prevEnd >= 30 ? { a: prevEnd, b: start } : null;
  };

  return (
    <div className="up-next-card">
      <div className="ag-head">
        <h2 className="h2 up-next-h">Schedule</h2>
        <AddEventLink onClick={() => setAdding('blank')} />
      </div>
      {adding && <AddEventPanel sheet date={date} draft={adding} onClose={() => setAdding(null)} />}
      <Problems data={data} />
      {allDay.length > 0 && (
        <div className="allday">
          <span className="allday-label">All day</span>
          {allDay.map((s) => (
            <button key={s.key} className={`event-chip${s.color ? ' cal' : ''}`} style={tint(s)} onClick={() => void open(s)}>
              {s.title}
            </button>
          ))}
        </div>
      )}
      {next ? (
        <button className="up-next" onClick={() => void open(next)}>
          <span className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="dot" style={{ background: next.color ?? 'var(--work)' }} />
            {next.start! <= nowMin ? 'Now' : 'Up next'} · {clock(next.start!)}
          </span>
          <span className="up-next-title">{next.title}</span>
          <span className="small up-next-link">{next.event?.source === 'own' ? 'Open event' : next.noteId ? 'Open meeting note' : 'Start meeting note'}</span>
        </button>
      ) : (
        <p className="small muted" style={{ padding: '4px 2px' }}>
          {past.length ? `All done on the calendar today.` : slots.length ? 'That’s it for today’s calendar.' : 'Nothing on the calendar today.'}
        </p>
      )}
      {past.length > 0 && next && (
        <button type="button" className="past-toggle small" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>
          {showPast ? 'Hide earlier' : `Earlier today · ${past.length}`}
        </button>
      )}
      {past.length > 0 && pastOpen && (
        <ul className="later past" aria-label="Earlier today">
          {past.map((s) => (
            <li key={s.key}>
              <button onClick={() => void open(s)}>
                <span className="dot" style={{ background: s.color ?? 'var(--work)' }} />
                <span className="later-time">{clock(s.start!)}</span>
                <span className="later-title">{s.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {later.length > 0 && (
        <ul className="later">
          {later.map((s, i) => {
            const gap = gapBefore(i);
            return (
              <li key={s.key}>
                {gap && (
                  <button className="later-free" onClick={() => setAdding(draftFor(gap.a, gap.b))}>
                    <Icon name="plus" size={12} />
                    <span className="later-time">{clock(gap.a)}</span>
                    <span className="later-title">Free · {howLong(gap.b - gap.a)}</span>
                  </button>
                )}
                <button onClick={() => void open(s)}>
                  <span className="dot" style={{ background: s.color ?? 'var(--work)' }} />
                  <span className="later-time">{clock(s.start!)}</span>
                  <span className="later-title">{s.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
