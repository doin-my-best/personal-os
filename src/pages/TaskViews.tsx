import { type CSSProperties, useMemo, useState } from 'react';
import { type TaskItem, clockLabel, friendlyDate, patchItem, useAct, useApi } from '../api';
import { useAreas } from '../areas';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { Check, ItemList, TitleText } from '../components/Items';
import { rhythm } from '../lib/repeat';
import { useUI } from '../ui';
import { Navigate } from 'react-router-dom';
import { statusOf } from '../lib/taskOptions';
import { useTaskOptions } from '../settings';
import './task-views.css';

type TasksData = { tasks: TaskItem[] };
const active = (t: TaskItem) => t.status !== 'done' && t.status !== 'dropped';

/* ---------- No date: everything open that hasn't been given a day ---------- */

export function NoDatePage() {
  const { data } = useApi<TasksData>('/api/actions?area=all', ['actions', 'all']);
  const list = (data?.tasks ?? []).filter((t) => active(t) && !t.dueDate);
  return (
    <div className="page narrow">
      <PageHeader title="No date" back={{ to: '/tasks', label: 'Tasks' }} />
      <p className="small muted">Open tasks that haven’t been given a day yet.</p>
      <section className="section">{data && <ItemList items={list} showDate={false} empty="Everything has a day. Nicely done." />}</section>
    </div>
  );
}

/* ---------- Repeating: every task that comes back, grouped by how often ---------- */

export function RepeatingPage() {
  const { data } = useApi<TasksData>('/api/actions?area=all', ['actions', 'all']);
  const groups = useMemo(() => {
    const by = new Map<string, { order: number; label: string; items: TaskItem[] }>();
    for (const t of (data?.tasks ?? []).filter((x) => active(x) && x.recurrence)) {
      const r = rhythm(t.recurrence!);
      const g = by.get(r.label) ?? { ...r, items: [] };
      g.items.push(t);
      by.set(r.label, g);
    }
    // Within a rhythm, the one coming up soonest first.
    for (const g of by.values()) g.items.sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9') || a.title.localeCompare(b.title));
    return [...by.values()].sort((a, b) => a.order - b.order);
  }, [data]);
  return (
    <div className="page narrow">
      <PageHeader title="Repeating" back={{ to: '/tasks', label: 'Tasks' }} />
      <p className="small muted">Everything that comes back on its own. Tap one to change how often it repeats, or to stop it.</p>
      {data && !groups.length && <p className="empty">Nothing repeats yet. Open any task and pick how often it comes back.</p>}
      {groups.map((g) => (
        <section className="section" key={g.label}>
          <h2 className="h2">{g.label}</h2>
          <ItemList items={g.items} />
        </section>
      ))}
    </div>
  );
}

/* ---------- By status: open tasks, grouped by your status labels, with a chip to show just one ---------- */

export function StatusPage() {
  const { data } = useApi<TasksData>('/api/actions?area=all', ['actions', 'all']);
  const opts = useTaskOptions();
  const [only, setOnly] = useState<string | null>(null);
  const open = (data?.tasks ?? []).filter(active);
  const groups = opts.statusList
    .filter((x) => !x.done)
    .map((x) => ({ ...x, items: open.filter((t) => statusOf(t, opts.statusList)?.id === x.id) }));
  const shown = groups.filter((g) => (only ? g.id === only : g.items.length));
  if (!opts.statuses) return <Navigate to="/tasks" replace />;
  return (
    <div className="page narrow">
      <PageHeader title="By status" back={{ to: '/tasks', label: 'Tasks' }} />
      <p className="small muted">Open tasks by where they stand. Change a task’s status from its sheet or with a right-click.</p>
      <div className="chip-row status-filter" role="group" aria-label="Show one status">
        <button type="button" className={`pill${only ? '' : ' on'}`} aria-pressed={!only} onClick={() => setOnly(null)}>
          All
        </button>
        {groups.map((g) => (
          <button key={g.id} type="button" className={`pill${only === g.id ? ' on' : ''}`} aria-pressed={only === g.id} onClick={() => setOnly(only === g.id ? null : g.id)}>
            <i style={{ background: g.color }} /> {g.label} <span className="faint">{g.items.length}</span>
          </button>
        ))}
      </div>
      {data && !shown.some((g) => g.items.length) && <p className="empty">{only ? 'Nothing here right now.' : 'No open tasks. Enjoy it.'}</p>}
      {shown.map((g) =>
        g.items.length ? (
          <section className="section" key={g.id}>
            <h2 className="h2 status-h" style={{ '--st': g.color } as CSSProperties}>
              {g.label} <span className="count">{g.items.length}</span>
            </h2>
            <ItemList items={g.items} />
          </section>
        ) : null,
      )}
    </div>
  );
}

/* ---------- All tasks, as a table ---------- */

type SortKey = 'due' | 'area' | 'title';
type DateFilter = 'any' | 'dated' | 'undated';
const PAGE = 25;

export function AllTasksPage() {
  const { data } = useApi<TasksData>('/api/actions?area=all', ['actions', 'all']);
  const areas = useAreas();
  const ui = useUI();
  const act = useAct();
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'due', dir: 1 });
  const [area, setArea] = useState('all');
  const [dated, setDated] = useState<DateFilter>('any');
  const [page, setPage] = useState(0);
  const [checking, setChecking] = useState<Set<string>>(new Set());

  const rows = useMemo(() => {
    const name = (id: string | null) => (id ? (areas.get(id)?.name ?? '') : '￿');
    const list = (data?.tasks ?? []).filter(
      (x) =>
        active(x) &&
        (area === 'all' || (area === 'none' ? !x.area : x.area === area)) &&
        (dated === 'any' || (dated === 'dated' ? !!x.dueDate : !x.dueDate)),
    );
    const byDue = (a: TaskItem, b: TaskItem) => {
      // Undated tasks always sit at the bottom, whichever way the dates run.
      if (!a.dueDate || !b.dueDate) return a.dueDate ? -1 : b.dueDate ? 1 : 0;
      return (a.dueDate.localeCompare(b.dueDate) || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99')) * sort.dir;
    };
    const byTitle = (a: TaskItem, b: TaskItem) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
    return [...list].sort((a, b) =>
      sort.key === 'due'
        ? byDue(a, b) || byTitle(a, b)
        : sort.key === 'area'
          ? name(a.area).localeCompare(name(b.area)) * sort.dir || byDue(a, b)
          : byTitle(a, b) * sort.dir,
    );
  }, [data, areas, sort, area, dated]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE, at * PAGE + PAGE);
  const sortBy = (key: SortKey) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
    setPage(0);
  };
  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };

  const complete = async (item: TaskItem) => {
    setChecking((s) => new Set(s).add(item.id));
    try {
      const r = await act(patchItem(item, { status: 'done' }));
      const undo = { label: 'Undo', run: () => void act(patchItem(item, r?.rolledTo ? { dueDate: item.dueDate } : { status: item.status })) };
      ui.toast(r?.rolledTo ? `Done. Next one ${friendlyDate(r.rolledTo).toLowerCase()}.` : 'Done', undo);
    } catch (e) {
      ui.toast((e as Error).message);
    } finally {
      setChecking((s) => {
        const n = new Set(s);
        n.delete(item.id);
        return n;
      });
    }
  };

  const head = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`tt-sort${sort.key === key ? ' on' : ''}`} onClick={() => sortBy(key)}>
        {label}
        {sort.key === key && <Icon name={sort.dir === 1 ? 'arrowUp' : 'arrowDown'} size={12} stroke={2.4} />}
      </button>
    </th>
  );

  return (
    <div className="page narrow">
      <PageHeader title="All tasks" back={{ to: '/tasks', label: 'Tasks' }} />
      <div className="tt-filters">
        <label className="tt-pick">
          <span className="sr-only">Area</span>
          <select value={area} onChange={(e) => filter(setArea)(e.target.value)}>
            <option value="all">All areas</option>
            {areas.areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            <option value="none">No area</option>
          </select>
        </label>
        <label className="tt-pick">
          <span className="sr-only">Date</span>
          <select value={dated} onChange={(e) => filter(setDated)(e.target.value as DateFilter)}>
            <option value="any">Any date</option>
            <option value="dated">Has a date</option>
            <option value="undated">No date</option>
          </select>
        </label>
      </div>

      {data && !rows.length ? (
        <p className="empty">Nothing matches. Try another filter.</p>
      ) : (
        <div className="tt-wrap">
          <table className="tt">
            <colgroup>
              <col className="tt-c-check" />
              <col className="tt-c-due" />
              <col className="tt-c-area" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th>
                  <span className="sr-only">Done</span>
                </th>
                {head('due', 'Due')}
                {head('area', 'Area')}
                {head('title', 'Task')}
              </tr>
            </thead>
            <tbody>
              {shown.map((x) => {
                const color = x.area ? areas.color(x.area) : undefined;
                return (
                  <tr key={x.id} onClick={() => ui.openItem(x)}>
                    <td className="tt-check">
                      <Check on={checking.has(x.id)} onClick={() => void complete(x)} label={`Complete ${x.title}`} />
                    </td>
                    <td className={`tt-due${x.dueDate ? '' : ' none'}`}>{x.dueDate ? friendlyDate(x.dueDate) : 'No date'}
                      {x.dueTime && <span className="tt-time">{clockLabel(x.dueTime)}</span>}</td>
                    <td>
                      {x.area ? (
                        <span className="tt-area" style={{ '--area': color } as CSSProperties} title={areas.get(x.area)?.name} aria-label={areas.get(x.area)?.name}>
                          <Icon name={areas.icon(x.area)} size={13} />
                        </span>
                      ) : (
                        <span className="tt-area none" title="No area" aria-label="No area" />
                      )}
                    </td>
                    <td className="tt-title">
                      <TitleText text={x.title} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > PAGE && (
        <div className="tt-pages">
          <button type="button" className="btn ghost" disabled={at === 0} onClick={() => setPage(at - 1)} aria-label="Previous page">
            <Icon name="chevronLeft" size={16} />
          </button>
          <span className="small muted">
            {at * PAGE + 1}–{Math.min(rows.length, at * PAGE + PAGE)} of {rows.length}
          </span>
          <button type="button" className="btn ghost" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} aria-label="Next page">
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
