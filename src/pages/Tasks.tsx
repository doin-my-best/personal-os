import { type CSSProperties, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { type Item, type TaskItem, addDays, api, friendlyDate, today, useApi } from '../api';
import { TaskDetail } from '../components/ItemDrawer';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, ItemList } from '../components/Items';
import { useAreas } from '../areas';
import './task-views.css';
import { defaultOpen, statusOf } from '../lib/taskOptions';
import { useTaskOptions } from '../settings';

/* ---------- Tasks: a card per area, and what's coming up ---------- */

type TasksData = { tasks: TaskItem[]; done: TaskItem[]; doneTotal?: number };

export function TasksPage() {
  const [params] = useSearchParams();
  const areas = useAreas();
  const { data: upcoming } = useApi<Item[]>('/api/upcoming', ['upcoming', today()]);
  const { data: unfiled } = useApi<TasksData>('/api/actions?area=none', ['actions', 'none']);
  const noArea = (unfiled?.tasks ?? []).filter((t) => t.status !== 'done' && t.status !== 'dropped').length;
  const { data: counts } = useApi<{ catchup?: number }>('/api/counts', ['counts', today()]);
  const { data: all } = useApi<TasksData>('/api/actions?area=all', ['actions', 'all']);
  const undated = all ? all.tasks.filter((t) => t.status !== 'done' && t.status !== 'dropped' && !t.dueDate).length : null;
  const overdue = all ? all.tasks.filter((t) => t.status !== 'done' && t.status !== 'dropped' && !!t.dueDate && t.dueDate < today()).length : null;
  const repeating = all ? all.tasks.filter((t) => t.status !== 'done' && t.status !== 'dropped' && !!t.recurrence).length : null;
  const waiting = counts?.catchup ?? 0;
  const opts = useTaskOptions();
  // The busiest status that isn't the plain starting one, as a quick read.
  const statusNote = (() => {
    if (!all || !opts.statuses) return '';
    const start = defaultOpen(opts.statusList)?.id;
    const tally = new Map<string, number>();
    for (const t of all.tasks) if (t.status !== 'done' && t.status !== 'dropped') {
      const st = statusOf(t, opts.statusList);
      if (st && st.id !== start && !st.done) tally.set(st.label, (tally.get(st.label) ?? 0) + 1);
    }
    const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? `${top[1]} ${top[0].toLowerCase()}` : '';
  })();

  // Old filter links (/tasks?area=work) open the area's own page.
  const legacy = params.get('area');
  if (legacy) return <Navigate to={`/tasks/${encodeURIComponent(legacy)}`} replace />;

  const groups = new Map<string, Item[]>();
  for (const i of upcoming ?? []) groups.set(i.dueDate!, [...(groups.get(i.dueDate!) ?? []), i]);

  return (
    <div className="page">
      <PageHeader title="Tasks" settings="/settings/tasks" />
      <div className="grid-cards tight">
        {areas.areas.map((a) => (
          <Link key={a.id} to={`/tasks/${a.id}`} className="area-card" style={{ '--area': a.color } as CSSProperties}>
            <Icon name={areas.icon(a.id)} size={22} className="area-icon" />
            <span className="area-name">{a.name}</span>
            <span className="small muted">{a.open ? `${a.open} open` : 'All clear'}</span>
          </Link>
        ))}
      </div>
      {/* Other ways to look at tasks: a plain list, so they read as places to go rather than more areas. */}
      <section className="section">
        <h2 className="h2">Views</h2>
        <nav className="view-list" aria-label="Task views">
          <Link to="/catch-up" className="view-row">
            <Icon name="review" size={18} />
            <span>Catch up</span>
            <span className="view-note">{waiting ? `${waiting} waiting` : 'All caught up'}</span>
            <Icon name="chevron" size={14} />
          </Link>
          {opts.statuses && (
            <Link to="/tasks/view/status" className="view-row">
              <Icon name="tag" size={18} />
              <span>By status</span>
              <span className="view-note">{statusNote}</span>
              <Icon name="chevron" size={14} />
            </Link>
          )}
          <Link to="/tasks/view/overdue" className="view-row">
            <Icon name="clock" size={18} />
            <span>Overdue</span>
            <span className="view-note">{overdue ?? ''}</span>
            <Icon name="chevron" size={14} />
          </Link>
          <Link to="/tasks/view/no-date" className="view-row">
            <Icon name="calendarOff" size={18} />
            <span>No date</span>
            <span className="view-note">{undated ?? ''}</span>
            <Icon name="chevron" size={14} />
          </Link>
          <Link to="/tasks/none" className="view-row">
            <Icon name="folder" size={18} />
            <span>No area</span>
            <span className="view-note">{noArea}</span>
            <Icon name="chevron" size={14} />
          </Link>
          <Link to="/tasks/view/repeating" className="view-row">
            <Icon name="repeat" size={18} />
            <span>Repeating</span>
            <span className="view-note">{repeating ?? ''}</span>
            <Icon name="chevron" size={14} />
          </Link>
          <Link to="/tasks/view/all" className="view-row">
            <Icon name="table" size={18} />
            <span>All tasks</span>
            <span className="view-note">Table</span>
            <Icon name="chevron" size={14} />
          </Link>
        </nav>
      </section>
      <section className="section">
        <h2 className="h2">Upcoming</h2>
        {upcoming && !upcoming.length && <p className="empty">Nothing coming up. Clear skies ahead.</p>}
        {[...groups.entries()].map(([d, list]) => (
          <div key={d} style={{ marginTop: 10 }}>
            <p className="small muted" style={{ fontWeight: 500 }}>
              {friendlyDate(d)}
            </p>
            <ItemList items={list} showDate={false} />
          </div>
        ))}
      </section>
    </div>
  );
}

/* ---------- One area's tasks (or the ones with no area) ---------- */

export function AreaTasksPage() {
  const { area = '' } = useParams();
  const areas = useAreas();
  const a = areas.get(area);
  const none = area === 'none';
  const known = none || !!a;
  const { data } = useApi<TasksData>(known ? `/api/actions?area=${encodeURIComponent(area)}` : null, ['actions', area]);

  const open = (data?.tasks ?? []).filter((t) => t.status !== 'done' && t.status !== 'dropped');

  return (
    <div className="page narrow area-actions" style={a ? ({ '--area': a.color } as CSSProperties) : undefined}>
      <PageHeader
        title={
          a ? (
            <h1 className="title area-title">
              <Icon name={areas.icon(a.id)} size={28} className="area-title-icon" />
              {a.name}
            </h1>
          ) : none ? (
            'No area'
          ) : (
            'Area'
          )
        }
        back={{ to: '/tasks', label: 'Tasks' }}
      />
      {!known && !areas.isLoading && <p className="empty">That area was removed. Its tasks moved along with it.</p>}
      {known && (
        <>
          <section className="section">
            <h2 className="h2">
              Open <span className="count">{open.length || ''}</span>
            </h2>
            {data && <ItemList items={open} showArea={false} reorderable empty={none ? 'Everything has an area.' : 'All clear here. Nice.'} />}
            {!none && <AddTask key={area} defaults={{ area }} placeholder={`Add to ${a!.name}`} />}
          </section>
          {!!data?.done.length && <DoneSection key={area} area={area} first={data.done} total={data.doneTotal ?? data.done.length} />}
        </>
      )}
    </div>
  );
}

/* ---------- Done, a page at a time ---------- */

const PAGE = 20;

/** Monday of the week a date falls in, as YYYY-MM-DD. */
function mondayOf(d: string) {
  const day = new Date(`${d}T12:00`).getDay();
  return addDays(d, -((day + 6) % 7));
}

const localDay = (iso: string) => {
  const t = new Date(iso);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

/**
 * An area's finished tasks, folded away by default. Opens to the 10 most recent, grouped by week,
 * with "Show more" bringing in older ones 20 at a time, so the list never has to load everything.
 */
function DoneSection({ area, first, total }: { area: string; first: TaskItem[]; total: number }) {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [end, setEnd] = useState(false);
  // Fresh data from the server (say, after finishing something) wins over pages loaded before it.
  const seen = new Set(first.map((t) => t.id));
  const items = [...first, ...more.filter((t) => !seen.has(t.id))];
  const left = Math.max(0, total - items.length);

  const loadMore = async () => {
    const last = items[items.length - 1];
    if (!last) return;
    setLoading(true);
    try {
      const page = await api<TaskItem[]>(`/api/actions/${encodeURIComponent(area)}/done?before=${last.id}&limit=${PAGE}`);
      setMore((m) => [...m, ...page]);
      if (page.length < PAGE) setEnd(true);
    } finally {
      setLoading(false);
    }
  };

  const thisWeek = mondayOf(today());
  const lastWeek = addDays(thisWeek, -7);
  const groups: { label: string; items: TaskItem[] }[] = [
    { label: 'This week', items: [] },
    { label: 'Last week', items: [] },
    { label: 'Earlier', items: [] },
  ];
  for (const t of items) {
    const d = t.completedAt ? localDay(t.completedAt) : '';
    groups[d >= thisWeek ? 0 : d >= lastWeek ? 1 : 2].items.push(t);
  }

  return (
    <section className="section done-section">
      <button className="h2" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
        Done <span className="count">{total}</span>
        <Icon name="chevron" size={14} className={open ? 'rot' : ''} />
      </button>
      {open && (
        <>
          {groups
            .filter((g) => g.items.length)
            .map((g) => (
              <div key={g.label} className="done-group">
                <h3 className="done-sub">{g.label}</h3>
                <ItemList items={g.items} showArea={false} />
              </div>
            ))}
          {left > 0 && !end && (
            <button className="btn ghost sm done-more" onClick={loadMore} disabled={loading}>
              {loading ? 'Loading…' : `Show more (${left} older)`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/* ---------- One task as a page (for links and search) ---------- */

export function TaskPage() {
  const { id } = useParams();
  return (
    <div className="page narrow">
      <TaskDetail key={id} id={id!} asPage />
    </div>
  );
}
