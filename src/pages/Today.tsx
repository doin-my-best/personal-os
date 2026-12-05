import { useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { type Habit, type Meeting, type TodayData, formatTime, formatTimeFull, parseDate, today, useAct, useApi } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, ItemList } from '../components/Items';
import { NoteEditor } from '../components/OutlineEditor';
import { conditions, fetchWeather } from '../lib/weather';
import { type Settings, type TodayModule, todayLayout, useSettings } from '../settings';
import { useIsMobile, useMedia } from '../ui';

export function TodayPage() {
  const d = today();
  const { data } = useApi<TodayData>('/api/today', ['today', d]);
  const { data: settings } = useSettings();
  const mobile = useIsMobile();
  const wide = useMedia('(min-width: 1024px)');
  const [showDone, setShowDone] = useState(false);
  const date = parseDate(d);
  const shown = todayLayout(settings?.todayModules)
    .filter((m) => m.on)
    .map((m) => m.id);
  // On a wide screen the schedule has its own column; otherwise it takes its place in the order.
  const side = wide && shown.includes('schedule');
  const main = side ? shown.filter((id) => id !== 'schedule') : shown;

  const render = (id: TodayModule) => {
    if (!data) return null;
    switch (id) {
      case 'schedule':
        return mobile ? <UpNext meetings={data.meetings} /> : <Schedule meetings={data.meetings} date={d} />;
      case 'tasks':
        return (
          <section className="section panel">
            <h2 className="h2">
              Today <span className="count">{data.items.length}</span>
            </h2>
            <ItemList items={data.items} showDate={false} />
            {!data.items.length && <p className="empty">Nothing on today yet.</p>}
            <AddTask defaults={{ dueDate: d }} placeholder="Add to today" />
          </section>
        );
      case 'waiting':
        return data.waiting.length ? (
          <section className="section panel">
            <h2 className="h2">
              Waiting <span className="count">{data.waiting.length}</span>
            </h2>
            <ItemList items={data.waiting} />
          </section>
        ) : null;
      case 'done':
        return data.done.length ? (
          <section className="section panel">
            <button className="h2" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone}>
              Done today <span className="count">{data.done.length}</span>
              <Icon name="chevron" size={14} className={showDone ? 'rot' : ''} />
            </button>
            {showDone && <ItemList items={data.done} showDate={false} />}
          </section>
        ) : null;
      case 'daily':
        return <DailyNote key={d} body={data.daily.body} date={d} />;
      case 'habits':
        return <Habits habits={data.habits} date={d} />;
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow={
          <>
            {date.toLocaleDateString(undefined, { weekday: 'long' })}
            {settings && <WeatherNow settings={settings} />}
          </>
        }
        title={date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
        aside={
          !!data?.counts.review && (
            <Link to="/review" className="tag-link">
              Review <span className="tag-count">{data.counts.review}</span>
            </Link>
          )
        }
      />

      <div className={`today-grid${side ? '' : ' solo'}`}>
        <div className="today-main">
          {main.map((id) => (
            <Fragment key={id}>{render(id)}</Fragment>
          ))}
        </div>
        {side && <aside className="today-side">{render('schedule')}</aside>}
      </div>
    </div>
  );
}

/** Conditions icon, current temperature, and today's high and low. Hidden until a location is set. */
function WeatherNow({ settings }: { settings: Settings }) {
  const place = settings.weatherLocation;
  const unit = settings.weatherUnit ?? 'F';
  const { data } = useQuery({
    queryKey: ['weather', place?.lat, place?.lon, unit],
    queryFn: () => fetchWeather(place!, unit),
    enabled: !!place,
    staleTime: 15 * 60_000,
    refetchInterval: 30 * 60_000,
    retry: 1,
  });
  if (!place || !data) return null;
  const c = conditions(data.code, data.day);
  return (
    <span className="weather" title={`${c.label} in ${place.name}. Weather by Open-Meteo.com`}>
      <Icon name={c.icon} size={15} />
      <span className="weather-now">{Math.round(data.temp)}°</span>
      <span className="weather-hl">
        H {Math.round(data.high)}° · L {Math.round(data.low)}°
      </span>
    </span>
  );
}

/** Today's daily note, edited right here. */
function DailyNote({ body, date }: { body: string; date: string }) {
  const act = useAct();
  return (
    <section className="section panel">
      <h2 className="h2" style={{ marginBottom: 10 }}>
        Daily note
        <span className="grow" />
        <Link to={`/daily/${date}`} className="btn ghost sm">
          Open
        </Link>
      </h2>
      <NoteEditor
        value={body}
        onSave={(b) => act({ path: `/api/daily/${date}`, method: 'PUT', body: { body: b } })}
        foldKey={`daily:${date}`}
        placeholder="Write about the day"
        minHeight={110}
      />
    </section>
  );
}

function Habits({ habits, date }: { habits: Habit[]; date: string }) {
  const act = useAct();
  if (!habits.length) return null;
  const log = (h: Habit, value: number) => act({ path: `/api/habits/${h.id}/log`, method: 'PUT', body: { date, value: Math.max(0, value) } });
  return (
    <section className="section panel">
      <h2 className="h2" style={{ marginBottom: 10 }}>
        Habits
      </h2>
      <div className="habits">
        {habits.map((h) => {
          const met = h.today >= h.target;
          const daysMet = h.week.filter((w) => w.value >= h.target).length;
          return (
            <div key={h.id} style={{ position: 'relative' }}>
              <button
                className={`habit${met ? ' met' : ''}`}
                style={{ width: '100%' }}
                onClick={() => log(h, h.kind === 'check' ? (met ? 0 : 1) : h.today + 1)}
                aria-label={h.kind === 'count' ? `${h.name}: ${h.today} of ${h.target}. Add one.` : `${h.name}: ${met ? 'done' : 'not yet'}`}
              >
                <span className="habit-top">
                  <span className="habit-name">{h.name}</span>
                  <span className="small muted">{h.kind === 'count' ? `${h.today} of ${h.target}` : met ? 'Done' : 'Not yet'}</span>
                </span>
                <span className="dots" aria-label={`Met ${daysMet} of the last 7 days`}>
                  {h.week.map((w) => (
                    <span key={w.date} className={`dot${w.value >= h.target ? ' on' : w.value > 0 ? ' part' : ''}`} />
                  ))}
                </span>
              </button>
              {h.kind === 'count' && h.today > 0 && (
                <button className="habit-minus" onClick={() => log(h, h.today - 1)} aria-label={`Remove one from ${h.name}`}>
                  <Icon name="minus" size={14} stroke={2.25} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const toMin = (t: string | null) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function Schedule({ meetings, date }: { meetings: Meeting[]; date: string }) {
  const nav = useNavigate();
  const now = useNow();
  const PX = 56;
  const starts = meetings.map((m) => toMin(m.startTime)).filter((x): x is number => x !== null);
  const ends = meetings.map((m) => toMin(m.endTime) ?? (toMin(m.startTime) ?? 0) + 30);
  const first = Math.min(8, ...starts.map((s) => Math.floor(s / 60)));
  const last = Math.max(18, ...ends.map((e) => Math.ceil(e / 60)));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const untimed = meetings.filter((m) => !m.startTime);

  return (
    <section className="section">
      <h2 className="h2" style={{ marginBottom: 14 }}>
        Schedule
        <span className="grow" />
        <button className="btn ghost sm" onClick={() => nav(`/notes/new?kind=meeting&date=${date}`)}>
          <Icon name="plus" size={14} /> Meeting
        </button>
      </h2>
      {untimed.map((m) => (
        <button key={m.id} className="event" style={{ position: 'static', marginBottom: 6, width: '100%' }} onClick={() => nav(`/notes/${m.id}`)}>
          <b>{m.title || 'Meeting'}</b>
        </button>
      ))}
      <div className="timeline" style={{ height: hours.length * PX }}>
        {hours.map((h) => (
          <div className="hour" key={h}>
            <span>{h === 12 ? '12 PM' : h > 12 ? `${h - 12} PM` : `${h} AM`}</span>
            <i />
          </div>
        ))}
        {meetings
          .filter((m) => m.startTime)
          .map((m) => {
            const s = toMin(m.startTime)!;
            const e = toMin(m.endTime) ?? s + 30;
            const top = ((s - first * 60) / 60) * PX + 1;
            const height = Math.max(24, ((e - s) / 60) * PX - 2);
            return (
              <button key={m.id} className="event" style={{ top, height }} onClick={() => nav(`/notes/${m.id}`)}>
                <b>{m.title || 'Meeting'}</b> <span className="t">{formatTime(m.startTime)}</span>
                {height > 40 && m.people.length > 0 && (
                  <>
                    <br />
                    <span className="t">{m.people.map((p) => p.name).join(', ')}</span>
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

function UpNext({ meetings }: { meetings: Meeting[] }) {
  const nav = useNavigate();
  const now = useNow();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const upcoming = meetings.filter((m) => (toMin(m.endTime) ?? (toMin(m.startTime) ?? 0) + 30) > nowMin);
  const next = upcoming[0];
  if (!next) return null;
  return (
    <Link to={`/notes/${next.id}`} className="up-next">
      <span className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--work)' }} />
        {toMin(next.startTime)! <= nowMin ? 'Now' : 'Up next'} · {formatTimeFull(next.startTime)}
        {next.endTime ? ` to ${formatTimeFull(next.endTime)}` : ''}
      </span>
      <span style={{ display: 'block', marginTop: 4, fontSize: 17, fontWeight: 500 }}>{next.title || 'Meeting'}</span>
      <span className="small" style={{ display: 'block', marginTop: 6, color: 'var(--accent-ink)', fontWeight: 500 }}>
        Open meeting note
        {upcoming.length > 1 ? ` · ${upcoming.length - 1} more today` : ''}
      </span>
    </Link>
  );
}
