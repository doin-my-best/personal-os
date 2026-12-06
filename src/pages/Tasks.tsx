import { type CSSProperties, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { type TaskItem, useApi } from '../api';
import { TaskDetail } from '../components/ItemDrawer';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, ItemList } from '../components/Items';
import { useAreas } from '../areas';
import { AreaChips, useAreaParam } from '../components/AreaFilter';
import { useIcons } from '../settings';
import { useUI } from '../ui';
import { ListCard, type ListT } from './Hobbies';

/* ---------- Actions: everything to do, filtered by area ---------- */

type ActionsData = { tasks: TaskItem[]; done: TaskItem[] };

export function ActionsPage() {
  const [area, setArea] = useAreaParam();
  const areas = useAreas();
  const ui = useUI();
  const icons = useIcons();
  const known = area === '' || area === 'none' || !!areas.get(area);
  const key = area === '' ? 'all' : area;
  const { data } = useApi<ActionsData>(known ? `/api/actions?area=${encodeURIComponent(key)}` : null, ['actions', key]);
  const { data: homeLists } = useApi<ListT[]>('/api/lists?section=home');
  const [showDone, setShowDone] = useState(false);
  const groceries = homeLists?.find((l) => l.name.toLowerCase() === 'groceries');
  const toBuy = groceries?.items.filter((i) => !i.done).length ?? 0;
  const a = areas.get(area);
  const filtered = area !== '' && area !== 'none';

  const open = (data?.tasks ?? []).filter((t) => t.status === 'open');
  const waiting = (data?.tasks ?? []).filter((t) => t.status === 'waiting');
  const someday = (data?.tasks ?? []).filter((t) => t.status === 'someday');
  const defaults = filtered ? { area } : {};

  return (
    <div className="page narrow" style={a ? ({ '--area': a.color } as CSSProperties) : undefined}>
      <PageHeader
        title="Actions"
        aside={
          groceries && (
            <Link to={`/lists/${groceries.id}`} className="tag-link">
              <Icon name={icons.list(groceries)} size={13} /> {groceries.name}
              {toBuy > 0 && <span className="tag-count">{toBuy}</span>}
            </Link>
          )
        }
        actions={
          <button className="btn" onClick={() => ui.openCapture('task')}>
            <Icon name="plus" size={16} /> New action
          </button>
        }
      />
      <AreaChips value={area} onChange={setArea} />
      {!known && !areas.isLoading && <p className="empty">That area was removed. Its actions moved when it was removed.</p>}
      <section className="section">
        <h2 className="h2">
          {a ? a.name : area === 'none' ? 'No area' : 'Open'} <span className="count">{open.length || ''}</span>
        </h2>
        {data && <ItemList items={open} showArea={!filtered} reorderable empty={area === 'none' ? 'Everything has an area.' : 'Nothing open here.'} />}
        <AddTask key={area} defaults={defaults} placeholder={a ? `Add to ${a.name}` : 'Add an action'} />
      </section>
      {waiting.length > 0 && (
        <section className="section">
          <h2 className="h2">
            Waiting <span className="count">{waiting.length}</span>
          </h2>
          <ItemList items={waiting} showArea={!filtered} />
        </section>
      )}
      {someday.length > 0 && (
        <section className="section">
          <h2 className="h2">
            Someday <span className="count">{someday.length}</span>
          </h2>
          <ItemList items={someday} showArea={!filtered} />
        </section>
      )}
      {!!data?.done.length && (
        <section className="section">
          <button className="h2" onClick={() => setShowDone((x) => !x)} aria-expanded={showDone}>
            Done <span className="count">{data.done.length}</span>
            <Icon name="chevron" size={14} className={showDone ? 'rot' : ''} />
          </button>
          {showDone && <ItemList items={data.done} showArea={!filtered} />}
        </section>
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
  if (data && !list) return <p className="empty">That list is gone.</p>;
  if (!list) return null;
  return (
    <div className="page narrow">
      <PageHeader
        back={{ to: '/actions', label: 'Actions' }}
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
