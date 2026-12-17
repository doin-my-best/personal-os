import { toBody } from '../lib/toBody';
import { fmtMinutes } from '../lib/clock';
/**
 * The weekly recap: a few bold, full-screen cards about your week, in the spirit of a year-in-review,
 * but every week. It turns up on the day and hour you pick, and you can open it any time.
 */
import { useQueryClient } from '@tanstack/react-query';
import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, parseDate, useApi } from '../api';
import { Icon, type IconName } from '../components/Icon';
import { useSettings } from '../settings';
import './recap.css';

type Recap = {
  start: string;
  end: string;
  weekEnd: string;
  partial: boolean;
  done: { week: number; prevWeek: number; month: number; year: number };
  days: { date: string; done: number }[];
  areas: { id: string; name: string; color: string; icon: string; done: number }[];
  unfiled: number;
  busiest: { date: string; done: number } | null;
  peakHour: number | null;
  events: { count: number; people: { id: string; name: string; times: number }[] };
  notes: { created: number; words: number };
  habits: { id: string; name: string; met: number }[];
  dayCount: number;
};

export type RecapSettings = { recapDay: number; recapHour: number; recapSeen: string | null; ready: string; unseen: boolean };

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const short = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const weekdayOf = (d: string) => parseDate(d).toLocaleDateString(undefined, { weekday: 'long' });
const hourLabel = (h: number) => fmtMinutes(h * 60);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const list = (names: string[]) =>
  names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;

export function useRecapSettings() {
  return useApi<RecapSettings>('/api/recap/settings', ['recap-settings']);
}

/* ---------- on Today ---------- */

/** A quiet link in Today's header once the week's recap has arrived, until you've seen it. */
export function RecapLine() {
  const { data } = useRecapSettings();
  if (!data?.unseen) return null;
  return (
    <Link to={`/recap?week=${data.ready}`} className="recap-line">
      <Icon name="sparkle" size={14} />
      <span className="lbl">Your recap is ready</span>
    </Link>
  );
}

/* ---------- the cards ---------- */

type Card = { id: string; bg: string; body: ReactNode };

/** Kind words for how this week compares with the last. Never a scolding. */
function compare(week: number, prev: number, partial: boolean) {
  if (!week) return partial ? 'The week’s still young.' : 'A quiet week. Rest is part of it.';
  if (!prev) return 'Up from a quiet week before. Nice.';
  if (week > prev) return `${plural(week - prev, 'more thing')} than last week. Look at you.`;
  if (week === prev) return 'Right in step with last week. Steady.';
  return partial ? 'And the week isn’t over yet.' : 'A lighter week. Those count too.';
}

const OUTROS = [
  'You showed up. That’s the whole thing.',
  'Not perfect. Pretty great, though.',
  'Same time next week?',
  'Doin’ your best looks good on you.',
];

function buildCards(r: Recap, onDone: () => void): Card[] {
  const cards: Card[] = [];
  const top = r.areas[0];
  const maxDay = Math.max(1, ...r.days.map((d) => d.done));

  cards.push({
    id: 'intro',
    bg: 'var(--accent)',
    body: (
      <>
        <p className="rc-eyebrow">Your week{r.partial ? ', so far' : ''}</p>
        <h1 className="rc-huge">
          {short(r.start)}
          <br />
          <span className="rc-to">to</span> {short(r.weekEnd)}
        </h1>
        <p className="rc-line">Here’s a look at what you got up to.</p>
      </>
    ),
  });

  cards.push({
    id: 'done',
    bg: '#1C1C1E',
    body: (
      <>
        <p className="rc-eyebrow">Done this week</p>
        <p className="rc-number">{r.done.week.toLocaleString()}</p>
        <p className="rc-line">{r.done.week === 1 ? 'thing, finished.' : 'things, finished.'}</p>
        <p className="rc-note">{compare(r.done.week, r.done.prevWeek, r.partial)}</p>
      </>
    ),
  });

  if (top) {
    const max = top.done;
    cards.push({
      id: 'areas',
      bg: top.color,
      body: (
        <>
          <p className="rc-eyebrow">Where your time went</p>
          <h2 className="rc-big">
            Mostly <b>{top.name}</b>
          </h2>
          <ul className="rc-bars">
            {r.areas.map((a) => (
              <li key={a.id}>
                <span className="rc-bar-label">
                  <Icon name={a.icon as IconName} size={16} />
                  {a.name}
                  <span className="rc-bar-n">{a.done}</span>
                </span>
                <span className="rc-bar" style={{ width: `${Math.max(6, (a.done / max) * 100)}%` }} />
              </li>
            ))}
          </ul>
          {r.unfiled > 0 && <p className="rc-note">Plus {plural(r.unfiled, 'thing')} with no area.</p>}
        </>
      ),
    });
  }

  if (r.busiest) {
    cards.push({
      id: 'busiest',
      bg: '#0E5C63',
      body: (
        <>
          <p className="rc-eyebrow">Your big day</p>
          <h2 className="rc-big">{weekdayOf(r.busiest.date)}</h2>
          <p className="rc-line">{plural(r.busiest.done, 'thing')} done in one day.</p>
          <div className="rc-week" aria-hidden="true">
            {r.days.map((d) => (
              <span key={d.date} className={d.date === r.busiest!.date ? 'on' : ''}>
                <i style={{ height: `${Math.max(4, (d.done / maxDay) * 100)}%` }} />
                <b>{parseDate(d.date).toLocaleDateString(undefined, { weekday: 'narrow' })}</b>
              </span>
            ))}
          </div>
          {r.peakHour !== null && <p className="rc-note">Your sweet spot was around {hourLabel(r.peakHour)}.</p>}
        </>
      ),
    });
  }

  if (r.events.count) {
    const names = r.events.people.map((p) => p.name.split(' ')[0]);
    const who = names.length > 3 ? list([...names.slice(0, 3), `${names.length - 3} more`]) : list(names);
    cards.push({
      id: 'events',
      bg: '#7A4FB5',
      body: (
        <>
          <p className="rc-eyebrow">On the calendar</p>
          <p className="rc-number">{r.events.count}</p>
          <p className="rc-line">{r.events.count === 1 ? 'event, attended.' : 'events, attended.'}</p>
          {names.length > 0 && <p className="rc-note">You spent time with {who}.</p>}
        </>
      ),
    });
  }

  if (r.notes.words || r.notes.created) {
    const pages = Math.round(r.notes.words / 250);
    cards.push({
      id: 'words',
      bg: '#B4532A',
      body: (
        <>
          <p className="rc-eyebrow">Words written</p>
          <p className="rc-number">{r.notes.words.toLocaleString()}</p>
          <p className="rc-line">
            {pages >= 1 ? `About ${plural(pages, 'page')} worth.` : 'Every one of them counts.'}
          </p>
          {r.notes.created > 0 && <p className="rc-note">Including {plural(r.notes.created, 'new note')}.</p>}
        </>
      ),
    });
  }

  if (r.habits.length) {
    cards.push({
      id: 'habits',
      bg: '#2F7D32',
      body: (
        <>
          <p className="rc-eyebrow">Habits</p>
          <h2 className="rc-big">Most days is plenty.</h2>
          <ul className="rc-habits">
            {r.habits.map((h) => (
              <li key={h.id}>
                <span>{h.name}</span>
                <span className="rc-dots" aria-label={`${h.met} of ${r.dayCount} days`}>
                  {Array.from({ length: r.dayCount }, (_, i) => (
                    <i key={i} className={i < h.met ? 'on' : ''} />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </>
      ),
    });
  }

  if (r.done.month || r.done.year) {
    const month = parseDate(r.end).toLocaleDateString(undefined, { month: 'long' });
    cards.push({
      id: 'longer',
      bg: '#1C1C1E',
      body: (
        <>
          <p className="rc-eyebrow">The longer view</p>
          <div className="rc-pair">
            <div>
              <p className="rc-number sm">{r.done.month.toLocaleString()}</p>
              <p className="rc-line">done in {month} so far</p>
            </div>
            <div>
              <p className="rc-number sm">{r.done.year.toLocaleString()}</p>
              <p className="rc-line">done in {r.end.slice(0, 4)}</p>
            </div>
          </div>
          <p className="rc-note">It adds up, one thing at a time.</p>
        </>
      ),
    });
  }

  const outro = OUTROS[Math.abs([...r.weekEnd].reduce((n, c) => n + c.charCodeAt(0), 0)) % OUTROS.length];
  cards.push({
    id: 'outro',
    bg: 'var(--accent)',
    body: (
      <>
        <p className="rc-eyebrow">That’s your week</p>
        <h2 className="rc-big">{outro}</h2>
        <button type="button" className="rc-cta" onClick={onDone}>
          Back to Today
        </button>
      </>
    ),
  });
  return cards;
}

/* ---------- the page ---------- */

export function RecapPage() {
  const [params] = useSearchParams();
  const week = params.get('week');
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data } = useApi<Recap>(`/api/recap${week ? `?week=${week}` : ''}`, ['recap', week ?? 'now']);
  const { data: settings } = useRecapSettings();
  const { data: app } = useSettings();
  const look = app?.recapLook ?? 'classic';
  const [i, setI] = useState(0);
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const close = () => (window.history.length > 1 ? nav(-1) : nav('/'));
  const cards = useMemo(() => (data ? buildCards(data, () => nav('/')) : []), [data, nav]);
  const last = cards.length - 1;

  // Opening this week's recap counts as seeing it, so the line on Today goes away.
  useEffect(() => {
    if (!data || !settings || settings.ready !== data.weekEnd || settings.recapSeen === data.weekEnd) return;
    void api('/api/recap/settings', { method: 'PATCH', body: { recapSeen: data.weekEnd } }).then(() =>
      qc.invalidateQueries({ queryKey: ['recap-settings'] }),
    );
  }, [data, settings, qc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight' || e.key === ' ') setI((n) => Math.min(last, n + 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const down = (e: PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY, t: Date.now() };
  };
  const up = (e: PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || (e.target as HTMLElement).closest('button, a')) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) setI((n) => (dx < 0 ? Math.min(last, n + 1) : Math.max(0, n - 1)));
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const left = e.clientX - box.left < box.width * 0.3;
      setI((n) => (left ? Math.max(0, n - 1) : Math.min(last, n + 1)));
    }
  };

  const card = cards[Math.min(i, last)];
  return toBody(
    <div className={`recap look-${look}`} role="dialog" aria-label="Your recap">
      <div
        className="rc-card"
        style={{ '--rc-bg': card?.bg ?? 'var(--accent)' } as CSSProperties}
        onPointerDown={down}
        onPointerUp={up}
      >
        <div className="rc-progress" aria-hidden="true">
          {cards.map((c, n) => (
            <span key={c.id} className={n < i ? 'past' : n === i ? 'now' : ''} />
          ))}
        </div>
        <button type="button" className="rc-close" onClick={close} aria-label="Close recap">
          <Icon name="x" size={22} />
        </button>
        {card ? (
          <div key={card.id} className="rc-body" aria-live="polite">
            {card.body}
          </div>
        ) : (
          <div className="rc-body">
            <p className="rc-eyebrow">Your week</p>
            <h1 className="rc-huge">One sec…</h1>
          </div>
        )}
        {card && i < last && (
          <span className="rc-hint">
            <span className="rc-touch">Tap to keep going</span>
            <span className="rc-mouse">Click or press → to keep going</span>
          </span>
        )}
      </div>
      {/* On a computer, arrows beside the card, since tapping its edge isn't how a mouse thinks. */}
      <button type="button" className="rc-step prev" aria-label="Previous card" disabled={i === 0} onClick={() => setI((n) => Math.max(0, n - 1))}>
        <Icon name="back" size={22} />
      </button>
      <button type="button" className="rc-step next" aria-label="Next card" disabled={i >= last} onClick={() => setI((n) => Math.min(last, n + 1))}>
        <Icon name="chevron" size={22} />
      </button>
    </div>
  );
}

/* ---------- Settings → Recap ---------- */

export function RecapSettingsSection() {
  const { data } = useRecapSettings();
  const qc = useQueryClient();
  if (!data) return null;
  const save = async (body: Partial<RecapSettings>) => {
    await api('/api/recap/settings', { method: 'PATCH', body });
    await qc.invalidateQueries({ queryKey: ['recap-settings'] });
  };
  return (
    <section className="section" id="recap-when" style={{ gap: 12 }}>
      <p className="muted" style={{ margin: 0 }}>
        Once a week, a few cards on what you got done, where your time went, and what you wrote. It shows up on Today
        when it’s ready.
      </p>
      <div className="recap-when">
        <label>
          <span className="small muted">Day</span>
          <select value={data.recapDay} onChange={(e) => save({ recapDay: Number(e.target.value) })}>
            {DAYS.map((d, n) => (
              <option key={d} value={n}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="small muted">Time</span>
          <select value={data.recapHour} onChange={(e) => save({ recapHour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="recap-now">
        <Link to="/recap" className="btn primary">
          <Icon name="sparkle" size={16} /> See this week’s recap now
        </Link>
        <Link to={`/recap?week=${data.ready}`} className="btn">
          Last recap
        </Link>
      </div>
    </section>
  );
}
