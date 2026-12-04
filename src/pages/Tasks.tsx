import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AREAS,
  AREA_LABEL,
  type Area,
  type Item,
  type ProjectItem,
  type Status,
  type TaskItem,
  addDays,
  friendlyDate,
  nextWeekday,
  patchItem,
  today,
  useAct,
  useApi,
} from '../api';
import { DateButtons } from '../components/ItemDrawer';
import { Icon } from '../components/Icon';
import { AddTask, Check, ItemList, TitleText } from '../components/Items';
import { MarkdownEditor } from '../components/Markdown';
import { useUI } from '../ui';
import { ListCard, type ListT } from './Hobbies';

/* ---------- Inbox ---------- */

export function InboxPage() {
  const { data } = useApi<TaskItem[]>('/api/inbox');
  return (
    <div className="page narrow">
      <header className="page-head">
        <h1 className="title">Inbox</h1>
      </header>
      <section className="section">
        {data && <ItemList items={data} empty="Inbox zero." />}
        <AddTask defaults={{}} placeholder="Add to Inbox" />
      </section>
    </div>
  );
}

/* ---------- Review ---------- */

export function ReviewPage() {
  const { data } = useApi<Item[]>('/api/review', ['review', today()]);
  const act = useAct();
  const ui = useUI();
  const t = today();
  const move = async (item: Item, body: Record<string, unknown>, msg?: string) => {
    await act(patchItem(item, body));
    if (msg) ui.toast(msg);
  };
  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1 className="title">Review</h1>
        </div>
        {!!data?.length && <span className="muted">{data.length} to sort</span>}
      </header>
      {data && !data.length && <p className="empty">All clear. Nothing is past its date.</p>}
      <ul className="rows">
        {(data ?? []).map((item) => (
          <li key={`${item.type}-${item.id}`} style={{ padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <Check square={item.type === 'project'} onClick={() => move(item, { status: 'done' }, 'Done')} label={`Complete ${item.title}`} />
              <div style={{ minWidth: 0 }}>
                <div>
                  {item.type === 'project' && item.number && <span className="chip" style={{ marginRight: 8 }}>{item.number}</span>}
                  <TitleText text={item.title} />
                </div>
                <div className="subline" style={{ marginTop: 2 }}>
                  <span className="when late">Was {friendlyDate(item.dueDate)}</span>
                  {item.type === 'task' && item.projectTitle && <span className="chip">{item.projectNumber ?? item.projectTitle}</span>}
                  {item.area && <span>{AREA_LABEL[item.area]}</span>}
                </div>
              </div>
            </div>
            <div className="field-row" style={{ paddingLeft: 32 }}>
              <button className="btn sm" onClick={() => move(item, { dueDate: t })}>
                Today
              </button>
              <button className="btn sm" onClick={() => move(item, { dueDate: addDays(t, 1) })}>
                Tomorrow
              </button>
              <button className="btn sm" onClick={() => move(item, { dueDate: nextWeekday(t, 1) })}>
                Next week
              </button>
              <label className="btn sm" style={{ position: 'relative' }}>
                Pick a date
                <input
                  type="date"
                  aria-label="Pick a date"
                  style={{ position: 'absolute', inset: 0, opacity: 0 }}
                  onChange={(e) => e.target.value && move(item, { dueDate: e.target.value })}
                />
              </label>
              <button className="btn sm ghost" onClick={() => move(item, { status: 'someday', dueDate: null }, 'Moved to Someday')}>
                Someday
              </button>
              <button className="btn sm ghost" onClick={() => move(item, { dueDate: null }, 'Date removed')}>
                No date
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Tasks overview ---------- */

export function TasksPage() {
  const { data: areas } = useApi<{ area: Area; openTasks: number; projects: number }[]>('/api/areas');
  const { data: upcoming } = useApi<Item[]>('/api/upcoming', ['upcoming', today()]);
  const [params, setParams] = useSearchParams();
  const creating = params.get('new') === 'project';

  const groups = new Map<string, Item[]>();
  for (const i of upcoming ?? []) groups.set(i.dueDate!, [...(groups.get(i.dueDate!) ?? []), i]);

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="title">Tasks</h1>
        <button className="btn" onClick={() => setParams({ new: 'project' })}>
          <Icon name="plus" size={16} /> New project
        </button>
      </header>
      {creating && <NewProject onDone={() => setParams({})} />}
      <div className="grid-cards tight">
        {AREAS.map((a) => {
          const s = areas?.find((x) => x.area === a);
          return (
            <Link key={a} to={`/tasks/${a}`} className="area-card">
              <span style={{ fontWeight: 600, fontSize: 15 }}>{AREA_LABEL[a]}</span>
              <span className="small muted">
                {s ? `${s.projects} ${s.projects === 1 ? 'project' : 'projects'} · ${s.openTasks} ${s.openTasks === 1 ? 'task' : 'tasks'}` : ' '}
              </span>
            </Link>
          );
        })}
      </div>
      <section className="section">
        <h2 className="h2">Upcoming</h2>
        {upcoming && !upcoming.length && <p className="empty">Nothing scheduled ahead.</p>}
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

export function NewProject({ area: fixedArea, onDone }: { area?: Area; onDone: () => void }) {
  const act = useAct();
  const nav = useNavigate();
  const [title, setTitle] = useState('');
  const [area, setArea] = useState<Area>(fixedArea ?? 'work');
  const [due, setDue] = useState<string | null>(null);
  return (
    <form
      className="card"
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        const p = await act({ path: '/api/projects', body: { title: title.trim(), area, dueDate: due } });
        onDone();
        nav(`/projects/${p.id}`);
      }}
    >
      <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Project name" aria-label="Project name" />
      {!fixedArea && (
        <div className="seg" role="group" aria-label="Area">
          {AREAS.map((a) => (
            <button key={a} type="button" className={area === a ? 'on' : ''} onClick={() => setArea(a)}>
              {AREA_LABEL[a]}
            </button>
          ))}
        </div>
      )}
      <DateButtons value={due} onChange={setDue} />
      <div className="field-row">
        <button className="btn primary" type="submit">
          Create{area === 'work' ? ' with next A-number' : ''}
        </button>
        <button className="btn ghost" type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/* ---------- Area ---------- */

export function AreaPage() {
  const area = useParams().area as Area;
  const { data } = useApi<{ projects: ProjectItem[]; tasks: TaskItem[]; done: Item[] }>(`/api/areas/${area}`);
  const { data: homeLists } = useApi<ListT[]>(area === 'home' ? '/api/lists?section=home' : null);
  const [creating, setCreating] = useState(false);
  const [showDone, setShowDone] = useState(false);
  if (!AREAS.includes(area)) return null;
  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <Link to="/tasks" className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Icon name="back" size={14} /> Tasks
          </Link>
          <h1 className="title">{AREA_LABEL[area]}</h1>
        </div>
        <button className="btn" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} /> New project
        </button>
      </header>
      {creating && <NewProject area={area} onDone={() => setCreating(false)} />}
      {!!data?.projects.length && (
        <section className="section">
          <h2 className="h2">
            Projects <span className="count">{data.projects.length}</span>
          </h2>
          <ItemList items={data.projects} showArea={false} />
        </section>
      )}
      <section className="section">
        <h2 className="h2">Tasks</h2>
        {data && <ItemList items={data.tasks} showArea={false} />}
        <AddTask defaults={{ area }} />
      </section>
      {(homeLists ?? []).map((l) => (
        <ListCard key={l.id} list={l} />
      ))}
      {!!data?.done.length && (
        <section className="section">
          <button className="h2" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone} style={{ color: 'var(--text-2)' }}>
            Done <span className="count">{data.done.length}</span>
          </button>
          {showDone && <ItemList items={data.done} showArea={false} />}
        </section>
      )}
    </div>
  );
}

/* ---------- Project ---------- */

type ProjectDetail = {
  project: ProjectItem;
  tasks: TaskItem[];
  notes: { id: string; kind: string; title: string; date: string | null; startTime: string | null }[];
};

export function ProjectPage() {
  const { id } = useParams();
  const { data } = useApi<ProjectDetail>(`/api/projects/${id}`);
  const act = useAct();
  const ui = useUI();
  const nav = useNavigate();
  const [title, setTitle] = useState('');
  const p = data?.project;
  useEffect(() => setTitle(p?.title ?? ''), [p?.title]);
  if (!p) return null;
  const save = (body: Record<string, unknown>) => act({ path: `/api/projects/${p.id}`, method: 'PATCH', body });
  const setStatus = async (s: Status, msg?: string) => {
    await save({ status: s });
    if (msg) ui.toast(msg);
  };
  const done = p.status === 'done';

  return (
    <div className="page narrow">
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Link to={`/tasks/${p.area}`} className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Icon name="back" size={14} /> {AREA_LABEL[p.area]}
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {p.number && (
            <span className="chip" style={{ fontSize: 14, padding: '3px 9px' }}>
              {p.number}
            </span>
          )}
          <input
            className="title-input"
            value={title}
            aria-label="Project name"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== p.title && save({ title: title.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </div>
        <div className="field-row" style={{ marginTop: 6 }}>
          <button className={`btn sm${done ? '' : ' primary'}`} onClick={() => setStatus(done ? 'open' : 'done', done ? 'Reopened' : 'Project done')}>
            <Icon name="check" size={14} /> {done ? 'Reopen' : 'Mark done'}
          </button>
          <div className="seg" role="group" aria-label="Status">
            {(['open', 'waiting', 'someday'] as Status[]).map((s) => (
              <button key={s} className={p.status === s ? 'on' : ''} onClick={() => setStatus(s)}>
                {s === 'open' ? 'Active' : s === 'waiting' ? 'Waiting' : 'Someday'}
              </button>
            ))}
          </div>
          <button className={`btn sm${p.flagged ? ' primary' : ''}`} onClick={() => save({ flagged: !p.flagged })} aria-pressed={p.flagged}>
            <Icon name="flag" size={14} /> Priority
          </button>
        </div>
      </header>

      <div className="field">
        <span className="label">Due</span>
        <DateButtons value={p.dueDate} onChange={(d) => save({ dueDate: d })} />
      </div>

      <section className="section">
        <MarkdownEditor value={p.body} onSave={(body) => save({ body })} placeholder="Project notes" minHeight={120} />
      </section>

      <section className="section">
        <h2 className="h2">
          Tasks <span className="count">{data.tasks.filter((t) => t.status !== 'done').length || ''}</span>
        </h2>
        <ItemList items={data.tasks} showProject={false} showArea={false} />
        <AddTask defaults={{ projectId: p.id }} />
      </section>

      <section className="section">
        <h2 className="h2">
          Notes and meetings
          <span className="grow" />
          <button className="btn ghost sm" onClick={() => nav(`/notes/new?projectId=${p.id}`)}>
            <Icon name="plus" size={14} /> Note
          </button>
          <button className="btn ghost sm" onClick={() => nav(`/notes/new?kind=meeting&projectId=${p.id}`)}>
            <Icon name="plus" size={14} /> Meeting
          </button>
        </h2>
        {!data.notes.length && <p className="empty">Nothing linked yet. Mention [[{p.number ?? p.title}]] in any note to link it here.</p>}
        <ul className="rows">
          {data.notes.map((n) => (
            <li key={n.id}>
              <Link to={`/notes/${n.id}`} className="row">
                <Icon name={n.kind === 'meeting' ? 'calendar' : 'notes'} size={16} />
                <span className="row-title" style={{ flex: 1 }}>
                  {n.title || n.date || 'Untitled'}
                </span>
                {n.date && <span className="small muted">{friendlyDate(n.date)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div>
        <button
          className="btn ghost danger sm"
          onClick={async () => {
            if (!confirm(`Delete ${p.number ?? ''} ${p.title} and its tasks?`)) return;
            await act({ path: `/api/projects/${p.id}`, method: 'DELETE' });
            nav(`/tasks/${p.area}`);
          }}
        >
          <Icon name="trash" size={14} /> Delete project
        </button>
      </div>
    </div>
  );
}
