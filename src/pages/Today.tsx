import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { type Habit, type Meeting, type TodayData, formatTime, formatTimeFull, parseDate, today, useAct, useApi } from '../api';
import { CaptureBar } from '../components/Capture';
import { Icon } from '../components/Icon';
import { AddTask, ItemList } from '../components/Items';
import { useIsMobile } from '../ui';

export function TodayPage() {
  const d = today();
  const { data } = useApi<TodayData>('/api/today', ['today', d]);
  const mobile = useIsMobile();
  const [showDone, setShowDone] = useState(false);
  const date = parseDate(d);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">{date.toLocaleDateString(undefined, { weekday: 'long' })}</p>
          <h1 className="title">{date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</h1>
        </div>
        {mobile ? (
          !!data?.counts.review && (
            <Link to="/review" className="btn" style={{ borderRadius: 22 }}>
              Review <span className="faint">{data.counts.review}</span>
            </Link>
          )
        ) : (
          <CaptureBar />
        )}
      </header>

      <div className="today-grid">
        <div className="today-main">
          <section className="section">
            <h2 className="h2">
              Today <span className="count">{data?.items.length ?? ''}</span>
            </h2>
            {data && <ItemList items={data.items} showDate={false} />}
            {data && !data.items.length && <p className="empty">Nothing on today yet.</p>}
            <AddTask defaults={{ dueDate: d }} placeholder="Add to today" />
            {!mobile && !!data?.counts.review && (
              <Link to="/review" className="add-row" style={{ color: 'var(--accent-ink)' }}>
                <Icon name="review" size={18} /> {data.counts.review} to review
              </Link>
            )}
          </section>

          {!!data?.waiting.length && (
            <section className="section">
              <h2 className="h2">
                Waiting <span className="count">{data.waiting.length}</span>
              </h2>
              <ItemList items={data.waiting} />
            </section>
          )}

          {!!data?.done.length && (
            <section className="section">
              <button className="h2" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone} style={{ color: 'var(--text-2)' }}>
                Done today <span className="count">{data.done.length}</span>
                <Icon name="chevron" size={14} className={showDone ? 'rot' : ''} />
              </button>
              {showDone && <ItemList items={data.done} showDate={false} />}
            </section>
          )}

          {data && <Habits habits={data.habits} date={d} />}
          {data && <Jot body={data.daily.body} date={d} />}
        </div>

        <aside className="today-side">{data && (mobile ? <UpNext meetings={data.meetings} /> : <Schedule meetings={data.meetings} date={d} />)}</aside>
      </div>
    </div>
  );
}

function Habits({ habits, date }: { habits: Habit[]; date: string }) {
  const act = useAct();
  if (!habits.length) return null;
  const log = (h: Habit, value: number) => act({ path: `/api/habits/${h.id}/log`, method: 'PUT', body: { date, value: Math.max(0, value) } });
  return (
    <section className="section">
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

function Jot({ body, date }: { body: string; date: string }) {
  const act = useAct();
  const nav = useNavigate();
  const [v, setV] = useState('');
  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2));
  return (
    <section className="section">
      <h2 className="h2" style={{ marginBottom: 10 }}>
        Jot
        <span className="grow" />
        <button className="btn ghost sm" onClick={() => nav(`/daily/${date}`)}>
          Daily note
        </button>
      </h2>
      <div className="jot">
        {!!lines.length && (
          <ul>
            {lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        )}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!v.trim()) return;
            const text = v;
            setV('');
            await act({ path: `/api/daily/${date}/jot`, body: { text } });
          }}
        >
          <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Anything on your mind" aria-label="New jot" style={{ width: '100%' }} />
        </form>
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
  if (!next)
    return (
      <button className="btn ghost sm" onClick={() => nav('/notes/new?kind=meeting')} style={{ alignSelf: 'flex-start' }}>
        <Icon name="plus" size={14} /> Meeting
      </button>
    );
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
