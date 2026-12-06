import { type CSSProperties, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { type Item, type TaskItem, friendlyDate, today, useApi } from '../api';
import { TaskDetail } from '../components/ItemDrawer';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, ItemList } from '../components/Items';
import { useAreas } from '../areas';
import { useIcons } from '../settings';
import { ListCard, type ListT } from './Hobbies';

/* ---------- Tasks: a card per area, Groceries, and what's coming up ---------- */

type TasksData = { tasks: TaskItem[]; done: TaskItem[] };

export function TasksPage() {
  const [params] = useSearchParams();
  const areas = useAreas();
  const icons = useIcons();
  const { data: upcoming } = useApi<Item[]>('/api/upcoming', ['upcoming', today()]);
  const { data: homeLists } = useApi<ListT[]>('/api/lists?section=home');
  const { data: unfiled } = useApi<TasksData>('/api/actions?area=none', ['actions', 'none']);
  const groceries = homeLists?.find((l) => l.name.toLowerCase() === 'groceries');
  const toBuy = groceries?.items.filter((i) => !i.done).length ?? 0;
  const noArea = (unfiled?.tasks ?? []).filter((t) => t.status === 'open' || t.status === 'waiting').length;

  // Old filter links (/tasks?area=work) open the area's own page.
  const legacy = params.get('area');
  if (legacy) return <Navigate to={`/tasks/${encodeURIComponent(legacy)}`} replace />;

  const groups = new Map<string, Item[]>();
  for (const i of upcoming ?? []) groups.set(i.dueDate!, [...(groups.get(i.dueDate!) ?? []), i]);

  return (
    <div className="page">
      <PageHeader title="Tasks" />
      <div className="grid-cards tight">
        {areas.areas.flatMap((a, i) => {
          const card = (
            <Link key={a.id} to={`/tasks/${a.id}`} className="area-card" style={{ '--area': a.color } as CSSProperties}>
              <Icon name={areas.icon(a.id)} size={22} className="area-icon" />
              <span className="area-name">{a.name}</span>
              <span className="small muted">{a.open ? `${a.open} open` : 'All clear'}</span>
            </Link>
          );
          // Groceries is a list, not an area. It sits second, right after the first area.
          return i === 0 && groceries
            ? [
                card,
                <Link key="groceries" to={`/lists/${groceries.id}`} className="area-card">
                  <Icon name={icons.list(groceries)} size={22} className="area-icon" />
                  <span className="area-name">{groceries.name}</span>
                  <span className="small muted">{toBuy ? `${toBuy} to get` : 'All set'}</span>
                </Link>,
              ]
            : [card];
        })}
      </div>
      {noArea > 0 && (
        <Link to="/tasks/none" className="no-area-link small muted">
          No area · {noArea}
        </Link>
      )}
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
  const [showDone, setShowDone] = useState(false);

  const open = (data?.tasks ?? []).filter((t) => t.status === 'open');
  const waiting = (data?.tasks ?? []).filter((t) => t.status === 'waiting');
  const someday = (data?.tasks ?? []).filter((t) => t.status === 'someday');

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
          {waiting.length > 0 && (
            <section className="section">
              <h2 className="h2">
                Waiting <span className="count">{waiting.length}</span>
              </h2>
              <ItemList items={waiting} showArea={false} />
            </section>
          )}
          {someday.length > 0 && (
            <section className="section">
              <h2 className="h2">
                Someday <span className="count">{someday.length}</span>
              </h2>
              <ItemList items={someday} showArea={false} />
            </section>
          )}
          {!!data?.done.length && (
            <section className="section">
              <button className="h2" onClick={() => setShowDone((x) => !x)} aria-expanded={showDone}>
                Done <span className="count">{data.done.length}</span>
                <Icon name="chevron" size={14} className={showDone ? 'rot' : ''} />
              </button>
              {showDone && <ItemList items={data.done} showArea={false} />}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- A checklist on its own page (Groceries) ---------- */

export function ListPage() {
  const { id } = useParams();
  const { data } = useApi<ListT[]>('/api/lists');
  const icons = useIcons();
  const list = data?.find((l) => l.id === id);
  if (data && !list) return <p className="empty">That list isn’t here anymore.</p>;
  if (!list) return null;
  return (
    <div className="page narrow">
      <PageHeader
        back={{ to: '/tasks', label: 'Tasks' }}
        title={
          <h1 className="title with-icon">
            <Icon name={icons.list(list)} size={28} stroke={1.5} /> {list.name}
          </h1>
        }
      />
      <ListCard list={list} hideTitle />
    </div>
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
