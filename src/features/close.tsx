import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { type TodayData, api, parseDate, today, useApi } from '../api';
import { useAreas } from '../areas';
import type { DoneDot } from '../components/DayLine';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import './close.css';
import { useUI } from '../ui';
import { DayRibbon, type Mark, marksFrom } from './ribbon';

export type DayRow = { date: string; closedAt: string; wentWell: string; doneCount: number; marks: Mark[] };

const EVENING = 17;
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const hm = (t: string | null) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

/** The hour, refreshed every few minutes, so the button appears in the evening without a reload. */
function useHour() {
  const [h, setH] = useState(() => new Date().getHours());
  useEffect(() => {
    const t = window.setInterval(() => setH(new Date().getHours()), 5 * 60_000);
    return () => clearInterval(t);
  }, []);
  return h;
}

/** "That'll do": closing out the day, at the end of Today's main column. */
export function ThatllDo() {
  const d = today();
  const { data: day } = useApi<{ date: string; closed: DayRow | null }>(`/api/days/${d}`, ['day', d]);
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const ui = useUI();
  const hour = useHour();
  if (!day) return null;

  if (day.closed) {
    const reopen = async () => {
      await api(`/api/days/${d}/close`, { method: 'DELETE' });
      await qc.invalidateQueries();
      ui.toast('Day reopened');
    };
    return (
      <div className="thatll-do closed">
        <Icon name="check" size={16} />
        <span>Day closed. That’ll do.</span>
        <span className="grow" />
        <Link to="/days" className="link">
          Past days
        </Link>
        <button type="button" className="link" onClick={reopen}>
          Reopen
        </button>
      </div>
    );
  }

  const evening = hour >= EVENING;
  return (
    <>
      <div className="thatll-do">
        {evening ? (
          <>
            <span>Wrapping up?</span>
            <span className="grow" />
            <button type="button" className="btn primary" onClick={() => setOpen(true)}>
              That’ll do
            </button>
          </>
        ) : (
          <>
            <span className="grow" />
            <button type="button" className="link" onClick={() => setOpen(true)}>
              Close the day early
            </button>
          </>
        )}
      </div>
      {open && <CloseSheet date={d} onClose={() => setOpen(false)} />}
    </>
  );
}

function CloseSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const { data } = useApi<TodayData>('/api/today', ['today', date]);
  const { data: done } = useApi<DoneDot[]>(`/api/days/${date}/done`, ['done-dots', date]);
  const areas = useAreas();
  const qc = useQueryClient();
  const ui = useUI();
  const carry = (data?.items ?? []).filter((i) => i.status === 'open' || i.status === 'waiting');
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [well, setWell] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Group what got done by area, in the order the areas are set.
  const groups = new Map<string, DoneDot[]>();
  for (const x of done ?? []) {
    const k = x.area ?? '';
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  const order = [...areas.areas.map((a) => a.id), ''].filter((k) => groups.has(k));
  const events = [
    ...((data as { events?: { id: string; title: string; startTime: string | null }[] } | undefined)?.events ?? []),
    ...(data?.meetings ?? []),
  ].filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i);
  const nDone = done?.length ?? 0;

  const save = async () => {
    setSaving(true);
    try {
      const move = carry.filter((c) => !skip.has(c.id)).map((c) => c.id);
      await api(`/api/days/${date}/close`, { method: 'POST', body: { move, wentWell: well } });
      await qc.invalidateQueries();
      ui.toast(move.length ? `That’ll do. ${move.length} moved to tomorrow.` : 'That’ll do.');
      onClose();
    } catch {
      setSaving(false);
    }
  };

  const toggle = (id: string) =>
    setSkip((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer close-sheet" role="dialog" aria-label="That’ll do">
        <div>
          <h2>That’ll do</h2>
          <div className="sub">{parseDate(date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        </div>

        <section className="close-part">
          <h3>What you did{nDone ? ` · ${nDone}` : ''}</h3>
          {!nDone && !events.length && <p className="close-empty">A quiet day. That counts too.</p>}
          {nDone > 0 && <DayRibbon marks={marksFrom(done ?? [])} />}
          {order.map((k) => (
            <div key={k || 'none'} className="close-area" style={k ? { ['--area-c' as string]: areas.color(k) } : undefined}>
              <div className="close-area-name">
                {k && <Icon name={areas.icon(k)} size={14} />}
                {k ? areas.name(k) : 'No area'}
              </div>
              <ul className="close-list">
                {groups.get(k)!.map((x) => (
                  <li key={x.id}>
                    <span>{x.title}</span>
                    <span className="when">{clock(x.completedAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!!events.length && (
            <div className="close-area">
              <div className="close-area-name">
                <Icon name="calendar" size={14} />
                Events
              </div>
              <ul className="close-list">
                {events.map((e) => (
                  <li key={e.id}>
                    <span>{e.title}</span>
                    <span className="when">{hm(e.startTime)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="close-part">
          <h3>Carries to tomorrow</h3>
          {carry.length ? (
            <ul className="close-list">
              {carry.map((c) => (
                <li key={c.id}>
                  <label>
                    <input type="checkbox" checked={!skip.has(c.id)} onChange={() => toggle(c.id)} />
                    <span>{c.title}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="close-empty">Nothing left open today.</p>
          )}
        </section>

        <section className="close-part">
          <h3>What went well?</h3>
          <input
            className="close-well"
            value={well}
            onChange={(e) => setWell(e.target.value)}
            maxLength={500}
            placeholder="Optional, one line"
            onKeyDown={(e) => e.key === 'Enter' && !saving && void save()}
          />
        </section>

        <div className="close-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Not yet
          </button>
          <button type="button" className="btn primary" onClick={save} disabled={saving}>
            {carry.length - skip.size > 0 ? `Close and move ${carry.length - skip.size}` : 'Close the day'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Past closed days, newest first. */
export function DaysPage() {
  const { data } = useApi<DayRow[]>('/api/days', ['days']);
  return (
    <div className="page narrow">
      <PageHeader title="Past days" back={{ to: '/more', label: 'More' }} />
      {data && !data.length && <p className="empty">Days you close with “That’ll do” show up here.</p>}
      <ul className="days-list">
        {data?.map((r) => (
          <li key={r.date}>
            <span className="d">{parseDate(r.date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span>
            <span className="n">{r.doneCount === 1 ? '1 done' : `${r.doneCount} done`}</span>
            {r.marks.length > 0 && <DayRibbon marks={r.marks} size="sm" />}
            {r.wentWell && <span className="w">{r.wentWell}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
