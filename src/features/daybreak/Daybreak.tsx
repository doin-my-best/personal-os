import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { type Occurrence, type TaskItem, type TodayData, addDays, api, today, useAct, useApi } from '../../api';
import { useAreas } from '../../areas';
import { Icon } from '../../components/Icon';
import { AddTask } from '../../components/Items';
import { fmtDate, fmtMinutes } from '../../lib/clock';
import { useDaySpan, useSettings } from '../../settings';
import { CatchUpDeck } from '../catchup';
import type { DoneDot } from '../../components/DayLine';
import { useFeatures } from '../registry';
import '../catchup.css';
import './daybreak.css';

/*
 * Daybreak · Plan your day. A short, skippable morning walk-through: yesterday's wins, catch up (only when
 * something slipped), the shape of today, and up to three picks that get a star at the top of Today.
 * The card offers itself on Today until you start it or wave it off; Settings can run it any time.
 */

type Step = 'back' | 'catchup' | 'shape' | 'picks' | 'set';

/** The Daybreak card on Today, until you've started or skipped it for the day. */
export function DaybreakCard() {
  const { on } = useFeatures();
  const { data: settings } = useSettings();
  const act = useAct();
  const d = today();
  const { data: day } = useApi<TodayData>('/api/today', ['today', d]);
  if (!settings || !on('daybreak') || settings.daybreak?.date === d) return null;
  // A brand-new account is still finding its feet. Daybreak waits for its second day, and then for a few things
  // to plan (tasks today, or something to catch up on), so it arrives when it has something to offer.
  const firstDay = !!settings.since && settings.since >= d;
  const young = !!settings.since && settings.since > addDays(d, -14);
  const plenty = !!day && (day.items.length >= 3 || (day.counts.catchup ?? 0) > 0);
  if (firstDay || (young && !plenty && !settings.daybreak)) return null;
  const skip = () => act({ path: '/api/settings', method: 'PATCH', body: { daybreak: { date: d, state: 'skipped', picks: [] } } });
  return (
    <div className="db-card">
      <Icon name="sun" size={22} className="db-card-icon" />
      <Link to="/daybreak" className="db-card-main">
        <span className="db-card-title">Daybreak</span>
        <span className="small muted">It takes just a minute to get your day on the right track.</span>
      </Link>
      <Link to="/daybreak" className="btn sm primary">
        Start
      </Link>
      <button type="button" className="icon-btn db-card-x" onClick={() => void skip()} aria-label="Skip Daybreak today">
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}

export function DaybreakPage() {
  const d = today();
  const nav = useNavigate();
  const act = useAct();
  const { data: settings } = useSettings();
  // Fetched fresh on open: a saved copy from yesterday could say nothing slipped when something did.
  const { data, isFetchedAfterMount } = useQuery<TodayData>({ queryKey: ['today', d], queryFn: () => api<TodayData>('/api/today'), refetchOnMount: 'always' });
  const [picks, setPicks] = useState<string[]>(() => (settings?.daybreak?.date === d ? settings.daybreak.picks : []));
  // Catch up only shows up when something slipped (decided once, so the step doesn't vanish mid-swipe).
  const [slipped, setSlipped] = useState<boolean | null>(null);
  useEffect(() => {
    if (data && isFetchedAfterMount && slipped === null) setSlipped((data.counts.catchup ?? 0) > 0);
  }, [data, isFetchedAfterMount, slipped]);
  const steps: Step[] = slipped ? ['back', 'catchup', 'shape', 'picks', 'set'] : ['back', 'shape', 'picks', 'set'];
  const [at, setAt] = useState(0);
  // How many Catch up cards are still waiting; once it's none, the button just moves on.
  const [cardsLeft, setCardsLeft] = useState<number | null>(null);
  const step = steps[Math.min(at, steps.length - 1)];

  const finish = (state: 'done' | 'skipped') => {
    void act({ path: '/api/settings', method: 'PATCH', body: { daybreak: { date: d, state, picks: state === 'done' ? picks : [] } } });
    nav('/', { replace: true });
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && nav('/');
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [nav]);

  // On the page itself, not inside the page's moving container: a full-screen sheet inside a transformed
  // parent gets pinned to that parent instead of the screen (and the tab bar can end up on top of it).
  return createPortal(
    <div className="db" role="dialog" aria-modal="true" aria-label="Daybreak">
      <div className="db-top">
        <span className="eyebrow db-brand">
          <Icon name="sun" size={14} /> Daybreak
        </span>
        <span className="db-dots" aria-hidden="true">
          {steps.map((s, i) => (
            <i key={s} className={i === at ? 'on' : i < at ? 'past' : ''} />
          ))}
        </span>
        {step !== 'set' ? (
          <button type="button" className="db-skip" onClick={() => finish('skipped')}>
            Skip for today
          </button>
        ) : (
          <span className="db-skip" />
        )}
      </div>

      <div className="db-frame">
      <div className="db-body" key={step}>
        {step === 'back' && <LookBack />}
        {step === 'catchup' && (
          <div className="db-step">
            <p className="db-kicker">Catch up</p>
            <h1 className="db-h">A few things from earlier</h1>
            <div className="catchup db-catchup">
              {/* When the deck's empty, the Next button below is the way on, so no second button here. */}
              <CatchUpDeck doneAction={<></>} onLeft={setCardsLeft} />
            </div>
          </div>
        )}
        {step === 'shape' && <Shape />}
        {step === 'picks' && <Picks items={data?.items ?? []} picks={picks} setPicks={setPicks} />}
        {step === 'set' && (
          <div className="db-step db-set">
            <span className="db-sun" aria-hidden="true">
              <Icon name="sun" size={34} stroke={1.6} />
            </span>
            <h1 className="db-h">You’re set. Do your best today.</h1>
            <p className="muted">{picks.length ? `Your ${picks.length === 1 ? 'pick is' : `${picks.length} picks are`} starred at the top of Today.` : 'Today’s list is waiting for you.'}</p>
          </div>
        )}
      </div>

      <div className="db-foot">
        {/* One way out, at the top ("Skip for today"); down here it's only Back. */}
        {at ? (
          <button type="button" className="btn ghost" onClick={() => setAt(at - 1)}>
            Back
          </button>
        ) : (
          <span />
        )}
        {step === 'set' ? (
          <button type="button" className="btn primary" onClick={() => finish('done')}>
            Let’s go
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => setAt(at + 1)}>
            {step === 'catchup' && cardsLeft !== 0 ? 'Skip the rest' : 'Next'}
          </button>
        )}
      </div>
      </div>
    </div>,
    document.body,
  );
}

/** Step 1: yesterday's wins. */
function LookBack() {
  const y = addDays(today(), -1);
  const { data } = useApi<DoneDot[]>(`/api/days/${y}/done`, ['done-dots', y]);
  const areas = useAreas();
  const n = data?.length ?? 0;
  return (
    <div className="db-step">
      <p className="db-kicker">Look back</p>
      <h1 className="db-h">{!data ? 'Yesterday…' : n ? `Yesterday you finished ${n} ${n === 1 ? 'thing' : 'things'}` : 'Yesterday was a quiet one'}</h1>
      {data && !n && <p className="muted">Rest counts too. Today’s a fresh page.</p>}
      {n > 0 && (
        <ul className="db-wins">
          {data!.slice(0, 5).map((x) => (
            <li key={x.id}>
              <i style={{ background: x.area ? areas.color(x.area) : 'var(--text-3)' }} />
              <span>{x.title}</span>
            </li>
          ))}
          {n > 5 && <li className="muted small">and {n - 5} more</li>}
        </ul>
      )}
    </div>
  );
}

/** Step 3: today's events as an agenda (times on the left, free stretches in between), and an add row. */
function Shape() {
  const d = today();
  const { data } = useApi<{ events: Occurrence[] }>(`/api/events?from=${d}&to=${d}`, ['db-events', d]);
  const span = useDaySpan();
  const areas = useAreas();
  // What's been added on this step, so each add has somewhere to show up (events first, then tasks).
  const [added, setAdded] = useState<{ key: number; kind: 'task' | 'event'; title: string; area: string | null; when?: string }[]>([]);
  const addedSorted = [...added].sort((a, b) => (a.kind === b.kind ? a.key - b.key : a.kind === 'event' ? -1 : 1));
  const events = (data?.events ?? []).filter((e) => e.allDay || e.start.slice(0, 10) <= d);
  const allDay = events.filter((e) => e.allDay);
  const mins = (iso: string) => {
    const t = new Date(iso);
    return t.getHours() * 60 + t.getMinutes();
  };
  const timed = events.filter((e) => !e.allDay).sort((a, b) => a.start.localeCompare(b.start));
  // The agenda: every event today (ones already over look faded), with free stretches of 30 minutes or more
  // between them from now on.
  const rows = useMemo(() => {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let from = Math.max(span.start, nowMin);
    const end = span.end || 1440;
    const out: ({ kind: 'event'; e: Occurrence; past: boolean } | { kind: 'free'; a: number; b: number })[] = [];
    for (const e of timed) {
      const s0 = mins(e.start);
      if (s0 - from >= 30) out.push({ kind: 'free', a: from, b: s0 });
      out.push({ kind: 'event', e, past: mins(e.end) <= nowMin });
      from = Math.max(from, mins(e.end));
    }
    if (end - from >= 30) out.push({ kind: 'free', a: from, b: end });
    return out;
  }, [timed, span.start, span.end]);
  const long = (m: number) => {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return [h ? `${h} hr` : '', r ? `${r} min` : ''].filter(Boolean).join(' ');
  };
  return (
    <div className="db-step">
      <p className="db-kicker">Today’s shape</p>
      <h1 className="db-h">{!data ? 'Looking at today…' : events.length ? `${events.length} ${events.length === 1 ? 'thing' : 'things'} on the calendar` : 'A wide open day'}</h1>
      <div className="db-shape">
        <div className="db-agenda">
          {allDay.length > 0 && (
            <div className="db-ag-row allday">
              <span className="db-ag-time">All day</span>
              <span className="db-ag-chips">
                {allDay.map((e) => (
                  <span key={e.id} className="db-ag-chip">
                    {e.title}
                  </span>
                ))}
              </span>
            </div>
          )}
          {rows.map((r, i) =>
            r.kind === 'event' ? (
              <div key={r.e.id} className={`db-ag-row${r.past ? ' past' : ''}`}>
                <span className="db-ag-time">
                  {fmtDate(new Date(r.e.start), { full: true })}
                  <span className="faint">{fmtDate(new Date(r.e.end), { full: true })}</span>
                </span>
                <span className="db-ag-event" style={{ borderColor: r.e.area ? areas.color(r.e.area) : 'var(--accent)' }}>
                  {r.e.title}
                </span>
              </div>
            ) : (
              <div key={`f${i}`} className="db-ag-row free">
                <span className="db-ag-time">{fmtMinutes(r.a, { full: true })}</span>
                <span className="db-ag-free">Free · {long(r.b - r.a)}</span>
              </div>
            ),
          )}
          {data && !events.length && !rows.length && <p className="muted">Nothing on the calendar.</p>}
        </div>
        <div className="db-shape-side">
          <p className="small muted">Something else happening today?</p>
          <div className="db-add">
            <AddTask
              defaults={{ dueDate: d }}
              placeholder="Add an event"
              requireArea
              events={{ date: d }}
              startAs="event"
              confirm
              onAdded={(x) => setAdded((l) => [...l, { ...x, key: Date.now() + l.length }])}
            />
          </div>
          {added.length > 0 && (
            <div className="db-added">
              <p className="small muted">Added just now</p>
              <ul>
                {addedSorted.map((x) => (
                  <li key={x.key}>
                    <i style={{ background: x.area ? areas.color(x.area) : 'var(--text-3)' }} />
                    <span className="db-added-title">{x.title}</span>
                    <span className="small muted">{x.kind === 'event' ? `Event${x.when ? ` · ${x.when}` : ''}` : `Task${x.when ? ` · ${x.when}` : ' · Today'}`}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Step 4: up to three picks from today's list. */
function Picks({ items, picks, setPicks }: { items: TaskItem[] | TodayData['items']; picks: string[]; setPicks: (p: string[]) => void }) {
  // Everything due today, steps included (a step shows which task it's part of).
  const open = (items as TaskItem[]).filter((i) => i.status !== 'done');
  const toggle = (id: string) => setPicks(picks.includes(id) ? picks.filter((x) => x !== id) : picks.length < 3 ? [...picks, id] : picks);
  return (
    <div className="db-step db-picks-step">
      <p className="db-kicker">What matters most</p>
      <h1 className="db-h">Pick up to three</h1>
      <p className="muted">{picks.length < 3 ? 'They get a star at the top of Today. The rest can wait if they need to.' : 'That’s three. Tap one to swap it out.'}</p>
      {open.length ? (
        <ul className="db-picks">
          {open.map((i) => {
            const on = picks.includes(i.id);
            return (
              <li key={i.id}>
                <button type="button" className={on ? 'on' : ''} onClick={() => toggle(i.id)} aria-pressed={on}>
                  <Icon name="star" size={18} stroke={on ? 2.2 : 1.6} />
                  <span className="db-pick-text">
                    <span>{i.title}</span>
                    {i.parentTitle && <span className="small muted">Part of {i.parentTitle}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Nothing on today’s list yet.</p>
      )}
      {/* Something else on your mind for today? Add it here and it joins the list to pick from. */}
      <div className="db-add">
        <AddTask defaults={{ dueDate: today() }} placeholder="Add a task for today" requireArea />
      </div>
    </div>
  );
}
