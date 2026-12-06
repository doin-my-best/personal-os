import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Meeting, api, parseDate, today, useAct } from '../api';
import { Icon } from './Icon';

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

type Slot = {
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
function slotsFor(meetings: Meeting[], events: CalEvent[], date: string): Slot[] {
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

const clock = (min: number, full = true) => {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const hh = h % 12 || 12;
  if (!full) return `${hh}:${String(m).padStart(2, '0')}`;
  return `${m ? `${hh}:${String(m).padStart(2, '0')}` : hh} ${h < 12 ? 'AM' : 'PM'}`;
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

  return (
    <section className="section">
      <h2 className="h2" style={{ marginBottom: 14 }}>
        Schedule
        <span className="grow" />
        <button className="btn ghost sm" onClick={() => nav(`/e/new?date=${date}`)}>
          <Icon name="plus" size={14} /> Event
        </button>
      </h2>
      <Problems data={data} />
      {allDay.length > 0 && (
        <div className="allday">
          {allDay.map((s) => (
            <button key={s.key} className={`event-chip${s.color ? ' cal' : ''}`} style={tint(s)} onClick={() => void open(s)}>
              {s.title}
            </button>
          ))}
        </div>
      )}
      <div className="timeline" style={{ height: hours.length * PX }}>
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
          const detail = s.people.length ? s.people.join(', ') : s.location;
          return (
            <button
              key={s.key}
              className={`event${s.color ? ' cal' : ''}`}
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
              <b>{s.title}</b> <span className="t">{clock(s.start!, false)}</span>
              {height > 40 && detail && (
                <>
                  <br />
                  <span className="t">{detail}</span>
                </>
              )}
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
  const [next, ...later] = upcoming;
  if (!slots.length && !data?.connected) return null;

  return (
    <div className="up-next-card">
      <Problems data={data} />
      {allDay.length > 0 && (
        <div className="allday">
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
            {next.start! <= nowMin ? 'Now' : 'Up next'} · {clock(next.start!)} to {clock(next.end!)}
          </span>
          <span className="up-next-title">{next.title}</span>
          {(next.location || next.people.length > 0) && <span className="small muted">{next.people.length ? next.people.join(', ') : next.location}</span>}
          <span className="small up-next-link">{next.event?.source === 'own' ? 'Open event' : next.noteId ? 'Open meeting note' : 'Start meeting note'}</span>
        </button>
      ) : (
        <p className="small muted" style={{ padding: '4px 2px' }}>
          Nothing else on the calendar today.
        </p>
      )}
      {later.length > 0 && (
        <ul className="later">
          {later.map((s) => (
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
    </div>
  );
}
