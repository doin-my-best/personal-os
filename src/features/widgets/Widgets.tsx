import { createContext, useContext, useState } from 'react';
import { fmtDate } from '../../lib/clock';
import { Link, useNavigate } from 'react-router-dom';
import { heroNavigate, takeLanding } from '../../lib/grow';
import { type Occurrence, type TodayData, addDays, friendlyDate, parseDate, today, useApi } from '../../api';
import { useAreas } from '../../areas';
import { AreaTag } from '../../components/AreaTag';
import { Icon, type IconName } from '../../components/Icon';
import type { NoteRow } from '../../pages/Notes';
import type { ListT } from '../../pages/Hobbies';
import { SHORTCUTS, type ShortcutId, useIcons, useSettings } from '../../settings';
import { type FeatureId, useFeatures } from '../registry';
import { useUI } from '../../ui';
import { groceriesOf } from '../../pages/Groceries';
import { KeepInTouch, useDue } from '../people/keepInTouch';
import './widgets.css';

/* Optional cards for Today, switched on in Settings → Today. Each makes one cached request and
   either shows something useful or quietly stays out of the way. */

export type WidgetId = 'notes' | 'recap' | 'people' | 'hobbies' | 'catchup' | 'upcoming' | 'keepintouch' | 'shortcuts' | 'countdown' | 'countup';

export function TodayWidget({ id, data, wide }: { id: WidgetId; data: TodayData; wide?: boolean }) {
  switch (id) {
    case 'shortcuts':
      return <Shortcuts catchup={data.counts.catchup ?? 0} wide={wide} />;
    case 'notes':
      return <RecentNotes />;
    case 'recap':
      return <WeekSoFar />;
    case 'people':
      return <People events={data.events ?? []} />;
    case 'hobbies':
      return <Hobbies />;
    case 'catchup':
      return <CatchUp count={data.counts.catchup ?? 0} />;
    case 'upcoming':
      return <ComingUp />;
    case 'keepintouch':
      return <KeepInTouchCard />;
    case 'countdown':
    case 'countup':
      return <CounterTile kind={id} />;
  }
}

/** True inside a half-width Today tile, so cards can tighten up: the title becomes the link. */
export const HalfTile = createContext(false);

function Card({ title, to, more, children }: { title: string; to?: string; more?: string; children: React.ReactNode }) {
  const half = useContext(HalfTile);
  return (
    <section className="section panel widget">
      <h2 className="h2">
        {half && to ? (
          <Link to={to} className="widget-title-link">
            {title} <Icon name="chevron" size={12} className="faint" />
          </Link>
        ) : (
          title
        )}
        <span className="grow" />
        {to && !half && (
          <Link to={to} className="btn ghost sm">
            {more ?? 'Open'}
          </Link>
        )}
      </h2>
      {children}
    </section>
  );
}

/** "3h ago", "Yesterday", "Mon", or a date, from an ISO time. */
function ago(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 18) return `${Math.round(mins / 60)}h ago`;
  return friendlyDate(new Intl.DateTimeFormat('en-CA').format(new Date(iso)));
}

/* ---------- Keep in touch ---------- */

/** Off by default. Shows only when someone's due, so most days it stays out of the way. */
function KeepInTouchCard() {
  const { data } = useDue();
  if (!data?.length) return null;
  return (
    <Card title="Keep in touch" to="/people" more="People">
      <KeepInTouch compact limit={2} />
    </Card>
  );
}

/* ---------- Recent notes ---------- */

function RecentNotes() {
  const { data } = useApi<{ items: NoteRow[] }>('/api/notes?kind=note&limit=5', ['widget-notes']);
  if (!data) return null;
  return (
    <Card title="Recent notes" to="/notes" more="All notes">
      {!data.items.length ? (
        <p className="empty">No notes yet. Your first one is a tap away.</p>
      ) : (
        <ul className="rows">
          {data.items.map((n) => (
            <li key={n.id}>
              <Link to={`/notes/${n.id}`} className="row widget-row">
                <span className="one-line" style={{ flex: 1, minWidth: 0 }}>
                  {n.title || 'Untitled'}
                </span>
                {n.area && <AreaTag id={n.area} on="notes" iconOnly static />}
                <span className="small muted nowrap">{ago(n.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ---------- This week so far (the recap, in miniature) ---------- */

type Recap = {
  done: { week: number; prevWeek: number };
  days: { date: string; done: number }[];
  areas: { id: string; name: string; color: string; done: number }[];
};

function WeekSoFar() {
  const { data } = useApi<Recap>('/api/recap', ['recap', 'now']);
  if (!data) return null;
  const top = data.areas[0];
  const max = Math.max(1, ...data.days.map((d) => d.done));
  const t = today();
  return (
    <Card title="This week" to="/recap" more="Recap">
      <div className="week-mini">
        <div className="week-num">
          <b>{data.done.week}</b>
          <span className="small muted">{data.done.week === 1 ? 'thing done' : 'things done'}</span>
          {top && (
            <span className="small week-top">
              Mostly <span style={{ color: top.color, fontWeight: 500 }}>{top.name}</span>
            </span>
          )}
          {!data.done.week && <span className="small muted">The week’s still young.</span>}
        </div>
        <div className="week-bars" aria-label="Done each day this week">
          {data.days.map((d) => (
            <span key={d.date} className={`week-bar${d.date === t ? ' today' : ''}${d.date > t ? ' later' : ''}`} title={`${friendlyDate(d.date)}: ${d.done}`}>
              <i style={{ height: `${Math.max(6, (d.done / max) * 100)}%` }} />
              <em>{parseDate(d.date).toLocaleDateString(undefined, { weekday: 'narrow' })}</em>
            </span>
          ))}
        </div>
      </div>
    </Card>
  );
}

/* ---------- Birthdays and who you're seeing ---------- */

type PersonRow = { id: string; name: string; birthday: string | null };

/** Days until a birthday stored as YYYY-MM-DD or --MM-DD. Feb 29 counts as Feb 28 in other years. */
function daysToBirthday(b: string) {
  const m = /^(?:\d{4}|-)-(\d{2})-(\d{2})$/.exec(b);
  if (!m) return null;
  const [ty, tm, td] = today().split('-').map(Number);
  const now = Date.UTC(ty, tm - 1, td);
  const on = (y: number) => {
    const last = new Date(Date.UTC(y, Number(m[1]), 0)).getUTCDate();
    return Date.UTC(y, Number(m[1]) - 1, Math.min(Number(m[2]), last));
  };
  let y = ty;
  if (on(y) < now) y++;
  return Math.round((on(y) - now) / 86_400_000);
}

function People({ events }: { events: Occurrence[] }) {
  const { data } = useApi<PersonRow[]>('/api/people', ['/api/people']);
  if (!data) return null;
  const soon = data
    .map((p) => ({ ...p, days: p.birthday ? daysToBirthday(p.birthday) : null }))
    .filter((p): p is PersonRow & { days: number } => p.days !== null && p.days <= 30)
    .sort((a, b) => a.days - b.days)
    .slice(0, 5);
  const seeing = [...new Map(events.flatMap((e) => e.people).map((p) => [p.id, p])).values()];
  if (!soon.length && !seeing.length) return null;
  return (
    <Card title="People" to="/people" more="Everyone">
      {seeing.length > 0 && (
        <p className="small widget-line">
          <Icon name="calendar" size={14} className="faint" />
          <span>
            Seeing today:{' '}
            {seeing.map((p, i) => (
              <span key={p.id}>
                {i > 0 && (i === seeing.length - 1 ? (seeing.length > 2 ? ', and ' : ' and ') : ', ')}
                <Link to={`/people/${p.id}`}>{p.name}</Link>
              </span>
            ))}
          </span>
        </p>
      )}
      {soon.length > 0 && (
        <ul className="rows">
          {soon.map((p) => (
            <li key={p.id}>
              <Link to={`/people/${p.id}`} className="row widget-row">
                <Icon name="gift" size={16} className="faint" />
                <span className="one-line" style={{ flex: 1, minWidth: 0 }}>
                  {p.name}
                </span>
                <span className={`small nowrap${p.days === 0 ? ' accent' : ' muted'}`}>
                  {p.days === 0 ? 'Birthday today' : p.days === 1 ? 'Tomorrow' : `In ${p.days} days`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ---------- Hobbies ---------- */

function Hobbies() {
  const { data } = useApi<ListT[]>('/api/lists?section=hobbies');
  const icons = useIcons();
  const navigate = useNavigate();
  // Back from the Hobbies page, the square you left from settles back into its spot.
  const [landed] = useState(() => takeLanding('hobby'));
  if (!data?.length) return null;
  // Just your lists, with how many are waiting in each: what's in them stays on the Hobbies page. With lots of
  // lists, the seven you opened most recently show, and a "+ more" square says how many others there are.
  const recent = recentLists();
  const ordered = [...data].sort((a, b) => rank(recent, a.id) - rank(recent, b.id));
  const shown = ordered.length > HOBBY_MAX + 1 ? ordered.slice(0, HOBBY_MAX) : ordered;
  const more = ordered.length - shown.length;
  return (
    <section className="section panel">
      <h2 className="h2">
        <Link to="/hobbies" className="widget-title-link">
          Hobbies <Icon name="chevron" size={12} className="faint" />
        </Link>
      </h2>
      {/* The same soft squares as Shortcuts: icon over name, with a small count in the corner. */}
      <ul className="sc-grid">
        {shown.map((l) => {
          const open = l.items.length;
          return (
            <li key={l.id}>
              <Link
                to="/hobbies"
                className={`sc${landed === l.id ? ' sc-land' : ''}`}
                onClick={(e) => {
                  remember(l.id);
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  const from = e.currentTarget;
                  heroNavigate(from, 'hobbies', () => navigate('/hobbies'), `hobby:${l.id}`);
                }}
                aria-label={`${l.name}${open ? `, ${open} waiting` : ''}`}
              >
                <Icon name={icons.list(l)} size={20} />
                <span className="sc-name">{l.name}</span>
                {open > 0 && <span className="sc-count">{open}</span>}
              </Link>
            </li>
          );
        })}
        {more > 0 && (
          <li>
            <Link to="/hobbies" className="sc sc-more">
              <span className="sc-more-n">+{more}</span>
              <span className="sc-name">more</span>
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}

// Two rows of four on a phone: seven lists and a "+ more" square.
const HOBBY_MAX = 7;
/** Where a list falls among the ones opened lately: most recent first, the rest after in their own order. */
const rank = (recent: string[], id: string) => {
  const i = recent.indexOf(id);
  return i === -1 ? recent.length : i;
};
function recentLists(): string[] {
  try {
    return JSON.parse(localStorage.getItem('pos-hobby-recent') ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Open Hobbies on the list you tapped (the page remembers its last list this way), and note it as recent. */
function remember(id: string) {
  try {
    localStorage.setItem('pos-hobby-list', id);
    localStorage.setItem('pos-hobby-recent', JSON.stringify([id, ...recentLists().filter((x) => x !== id)].slice(0, 30)));
  } catch {}
}

/* ---------- Catch up ---------- */

function CatchUp({ count }: { count: number }) {
  if (!count) return null;
  return (
    <section className="section panel widget widget-catchup">
      <div>
        <div className="widget-big">{count}</div>
        <div className="small muted">{count === 1 ? 'thing slipped past its day. It happens.' : 'things slipped past their day. It happens.'}</div>
      </div>
      <Link to="/catch-up" className="btn">
        Catch up
      </Link>
    </section>
  );
}

/* ---------- Coming up ---------- */

function ComingUp() {
  const from = addDays(today(), 1);
  const to = addDays(today(), 30);
  const { data } = useApi<{ events: Occurrence[] }>(`/api/events?from=${from}&to=${to}`, ['widget-upcoming', from]);
  const areas = useAreas();
  if (!data) return null;
  const next = data.events.slice(0, 3);
  return (
    <Card title="Coming up" to="/calendar" more="Calendar">
      {!next.length ? (
        <p className="empty">Nothing planned for the next few weeks. Wide open.</p>
      ) : (
        <ul className="rows">
          {next.map((e) => {
            const d = e.allDay ? e.start.slice(0, 10) : new Intl.DateTimeFormat('en-CA').format(new Date(e.start));
            const time = e.allDay ? 'All day' : fmtDate(new Date(e.start), { full: true });
            const color = e.source === 'own' && e.area ? areas.color(e.area) : e.color;
            const row = (
              <>
                <span className="widget-dot" style={{ background: color }} />
                <span className="one-line" style={{ flex: 1, minWidth: 0 }}>
                  {e.title}
                </span>
                <span className="small muted nowrap">
                  {friendlyDate(d)} · {time}
                </span>
              </>
            );
            return (
              <li key={e.id}>
                {e.eventId ? (
                  <Link to={`/e/${e.eventId}`} className="row widget-row">
                    {row}
                  </Link>
                ) : (
                  <Link to="/calendar" className="row widget-row">
                    {row}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ---------- Shortcuts: one row, one to four of them sharing it equally ---------- */

export const SHORTCUT_META: Record<ShortcutId, { icon: IconName; to?: string; feature?: FeatureId }> = {
  search: { icon: 'search' },
  newnote: { icon: 'notes' },
  groceries: { icon: 'cart', to: '/groceries', feature: 'groceries' },
  breather: { icon: 'smile', to: '/breather', feature: 'breather' },
  recap: { icon: 'sparkle', to: '/recap', feature: 'recap' },
  collection: { icon: 'trophy', to: '/collection', feature: 'collection' },
  catchup: { icon: 'review', to: '/catch-up' },
  weather: { icon: 'cloudSun', to: '/weather', feature: 'weather' },
  people: { icon: 'people', to: '/people', feature: 'people' },
  hobbies: { icon: 'hobbies', to: '/hobbies', feature: 'hobbies' },
  habits: { icon: 'leaf', to: '/habits', feature: 'habits' },
};

function Shortcuts({ catchup, wide }: { catchup: number; wide?: boolean }) {
  const ui = useUI();
  const { on, settings } = useFeatures();
  const { data: homeLists } = useApi<ListT[]>('/api/lists?section=home');
  const toGet = groceriesOf(homeLists)?.items.filter((i) => !i.done).length ?? 0;
  const picked = (settings?.shortcuts ?? ['search', 'newnote', 'groceries', 'breather']).filter((k) => {
    const f = SHORTCUT_META[k]?.feature;
    return SHORTCUT_META[k] && (!f || on(f));
  });
  // One to four, side by side in a single row, each taking an equal share of it.
  const shown = picked.slice(0, 4);
  const badge = (k: ShortcutId) => (k === 'groceries' && toGet ? String(toGet) : k === 'catchup' && catchup ? String(catchup) : null);
  return (
    <section className="section panel">
      <h2 className="h2">Shortcuts</h2>
      <ul className="sc-row" role="group" aria-label="Shortcuts">
        {shown.map((k) => {
          const m = SHORTCUT_META[k];
          const b = badge(k);
          const inner = (
            <>
              <Icon name={m.icon} size={20} />
              <span className="sc-name">{SHORTCUTS[k]}</span>
              {b && <span className="sc-count">{b}</span>}
            </>
          );
          const label = `${SHORTCUTS[k]}${b ? `, ${b}` : ''}`;
          return (
            <li key={k}>
              {m.to ? (
                <Link to={m.to} className="sc" aria-label={label}>
                  {inner}
                </Link>
              ) : (
                <button type="button" className="sc" aria-label={label} onClick={() => (k === 'search' ? ui.openPalette() : ui.openCapture('note'))}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- Countdown and count up ---------- */

/** Asks Today to open the editor for a counter tile. */
export const editCounter = (kind: 'countdown' | 'countup') => window.dispatchEvent(new CustomEvent('dmb:counter', { detail: kind }));

const daysBetween = (a: string, b: string) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000);

/** "4 months", "1 year, 3 months": the long view for a count up past two months. */
function span(from: string, to: string) {
  const a = parseDate(from);
  const b = parseDate(to);
  let months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
  if (b.getDate() < a.getDate()) months--;
  const y = Math.floor(months / 12);
  const m = months % 12;
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [part(y, 'year'), part(m, 'month')].filter(Boolean).join(', ');
}

/** Days worth a quiet note on a count up, plus every anniversary. */
const MILESTONES = [7, 30, 60, 90, 100, 180, 200, 300, 500, 1000];

/** The next goal a count up is heading for: the milestones, then each year after. */
function nextGoal(n: number) {
  const marks = [7, 30, 60, 90, 180, 365];
  const next = marks.find((m) => m > n) ?? Math.ceil((n + 1) / 365) * 365;
  const prev = [...marks].reverse().find((m) => m <= n) ?? (n >= 365 ? Math.floor(n / 365) * 365 : 0);
  return { prev: next > 365 ? next - 365 : prev, next };
}
const goalName = (d: number) => (d % 365 === 0 ? `${d / 365} ${d === 365 ? 'year' : 'years'}` : `${d} days`);

/**
 * A grid of small squares, one per day (or per week once there are too many to fit), the ones gone by filled in.
 * A countdown fills toward its day; a count up fills toward its next milestone.
 */
function DaySquares({ total, done }: { total: number; done: number }) {
  // Two rows at most, so the tile stays two units tall: days, then weeks, then months as the span grows.
  const per = total <= 28 ? 1 : total <= 28 * 7 ? 7 : 30;
  const n = Math.ceil(total / per);
  const filled = Math.min(n, Math.floor(done / per));
  return (
    <span className="day-squares" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < filled ? 'on' : i === filled ? 'now' : ''} />
      ))}
    </span>
  );
}

/**
 * A countdown to a day ahead, or a count up from a day behind (a streak, a fresh start, sober days). Counting
 * up is gentle on purpose: changing the date is a fresh start, never a broken streak.
 */
function CounterTile({ kind }: { kind: 'countdown' | 'countup' }) {
  const { data: settings } = useSettings();
  const c = settings?.counters?.[kind];
  const d = today();
  if (!settings) return null;
  if (!c) {
    return (
      <section className="section panel widget counter empty">
        <button type="button" className="counter-set" onClick={() => editCounter(kind)}>
          <span className="h2 counter-h">{kind === 'countdown' ? 'Countdown' : 'Count up'}</span>
          <span className="counter-label">{kind === 'countdown' ? 'Count down to a day' : 'Count the days since'}</span>
          <span className="small muted">Set a date</span>
        </button>
      </section>
    );
  }
  const n = kind === 'countdown' ? daysBetween(d, c.date) : daysBetween(c.date, d);
  const when = parseDate(c.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: parseDate(c.date).getFullYear() === parseDate(d).getFullYear() ? undefined : 'numeric' });
  let big = String(Math.abs(n));
  let unit = Math.abs(n) === 1 ? 'day' : 'days';
  let note = '';
  if (kind === 'countdown') {
    if (n === 0) [big, unit, note] = ['Today', '', 'It’s here'];
    else if (n < 0) note = `${Math.abs(n) === 1 ? 'Yesterday' : `${Math.abs(n)} days ago`}. Tap to set the next one`;
    else note = `until ${when}`;
    if (n < 0) [big, unit] = ['Done', ''];
  } else {
    if (n < 0) [big, unit, note] = [String(-n), -n === 1 ? 'day' : 'days', `until it starts, ${when}`];
    else {
      const a = parseDate(c.date);
      const t = parseDate(d);
      const anniversary = n > 0 && a.getMonth() === t.getMonth() && a.getDate() === t.getDate();
      note = anniversary ? `${t.getFullYear() - a.getFullYear()} ${t.getFullYear() - a.getFullYear() === 1 ? 'year' : 'years'} today` : MILESTONES.includes(n) ? `${n} days. That’s a milestone` : n >= 60 ? span(c.date, d) : `since ${when}`;
    }
  }
  // The squares: a countdown from the day you set it, a count up toward its next milestone.
  let squares: { total: number; done: number; caption: string } | null = null;
  if (kind === 'countdown' && n > 0) {
    const from = c.from && c.from <= d ? c.from : d;
    const total = Math.max(1, daysBetween(from, c.date));
    squares = { total, done: daysBetween(from, d), caption: '' };
  } else if (kind === 'countup' && n >= 0) {
    const g = nextGoal(n);
    squares = { total: g.next - g.prev, done: n - g.prev, caption: `${g.next - n} to go until ${goalName(g.next)}` };
  }
  return (
    <section className={`section panel widget counter ${kind}`}>
      <button type="button" className="counter-body" onClick={() => editCounter(kind)} aria-label={`${c.label || TODAY_LABEL[kind]}: ${big} ${unit}. Edit`}>
        <span className="h2 counter-h">{c.label || TODAY_LABEL[kind]}</span>
        <span className="counter-num">
          {big}
          {unit && <small>{unit}</small>}
        </span>
        {note && !(kind === 'countup' && squares) && <span className="small muted counter-note">{note}</span>}
        {squares && <DaySquares total={squares.total} done={squares.done} />}
        {squares?.caption && <span className="small faint counter-cap">{squares.caption}</span>}
      </button>
    </section>
  );
}
const TODAY_LABEL = { countdown: 'Countdown', countup: 'Count up' } as const;
