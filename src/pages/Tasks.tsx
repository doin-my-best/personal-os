import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AREAS, AREA_LABEL, type Area, type Item, type TaskItem, addDays, friendlyDate, nextWeekday, patchItem, today, useAct, useApi } from '../api';
import { NumberEditor, TaskDetail } from '../components/ItemDrawer';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, Check, ItemList, TitleText } from '../components/Items';
import { useIcons } from '../settings';
import { useUI } from '../ui';
import { ListCard, type ListT } from './Hobbies';

/* ---------- Inbox ---------- */

export function InboxPage() {
  const { data } = useApi<TaskItem[]>('/api/inbox');
  return (
    <div className="page narrow">
      <PageHeader title="Inbox" />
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
  const moveAll = async (to: string, label: string) => {
    const r = await act({ path: '/api/review/move', body: { to } });
    ui.toast(`Moved ${r.moved.length} to ${label}`, { label: 'Undo', run: () => void act({ path: '/api/review/restore', body: { moved: r.moved } }) });
  };
  const move = async (item: Item, body: Record<string, unknown>, msg?: string) => {
    await act(patchItem(item, body));
    if (msg) ui.toast(msg);
  };
  return (
    <div className="page narrow">
      <PageHeader title="Review" aside={!!data?.length && <span className="eyebrow">{data.length} to sort</span>} />
      {data && !data.length && <p className="empty">All clear. Nothing is past its date.</p>}
      {!!data?.length && data.length > 1 && (
        <div className="field-row">
          <button className="btn" onClick={() => moveAll(t, 'today')}>
            Move all to today
          </button>
          <button className="btn ghost" onClick={() => moveAll(nextWeekday(t, 1), 'Monday')}>
            Move all to Monday
          </button>
        </div>
      )}
      <ul className="rows">
        {(data ?? []).map((item) => (
          <li key={item.id} style={{ padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <Check onClick={() => move(item, { status: 'done' }, 'Done')} label={`Complete ${item.title}`} />
              <button style={{ minWidth: 0, textAlign: 'left' }} onClick={() => ui.openItem(item)}>
                <div>
                  {item.number && <span className="chip num">{item.number}</span>}
                  <TitleText text={item.title} />
                </div>
                <div className="subline" style={{ marginTop: 2 }}>
                  <span className="when late">Was {friendlyDate(item.dueDate)}</span>
                  {item.parentId && (
                    <span className="chip">
                      <Icon name="corner" size={11} stroke={2} />
                      {item.parentNumber ?? item.parentTitle}
                    </span>
                  )}
                  {item.area && !item.parentId && <span>{AREA_LABEL[item.area]}</span>}
                </div>
              </button>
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
  const { data: areas } = useApi<{ area: Area; open: number }[]>('/api/areas');
  const { data: upcoming } = useApi<Item[]>('/api/upcoming', ['upcoming', today()]);
  const { data: homeLists } = useApi<ListT[]>('/api/lists?section=home');
  const ui = useUI();
  const icons = useIcons();
  const groceries = homeLists?.find((l) => l.name.toLowerCase() === 'groceries') ?? homeLists?.[0];
  const toBuy = groceries?.items.filter((i) => !i.done).length ?? 0;

  const groups = new Map<string, Item[]>();
  for (const i of upcoming ?? []) groups.set(i.dueDate!, [...(groups.get(i.dueDate!) ?? []), i]);

  return (
    <div className="page">
      <PageHeader
        title="Tasks"
        actions={
          <button className="btn" onClick={() => ui.openCapture('task')}>
            <Icon name="plus" size={16} /> New task
          </button>
        }
      />
      <div className="grid-cards tight">
        {AREAS.flatMap((a) => {
          const n = areas?.find((x) => x.area === a)?.open;
          const card = (
            <Link key={a} to={`/tasks/${a}`} className="area-card">
              <Icon name={icons.area(a)} size={22} className="area-icon" />
              <span className="area-name">{AREA_LABEL[a]}</span>
              <span className="small muted">{n === undefined ? ' ' : `${n} open`}</span>
            </Link>
          );
          // Groceries sits second, right after Work.
          return a === 'work' && groceries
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

/* ---------- Area ---------- */

export function AreaPage() {
  const area = useParams().area as Area;
  const { data } = useApi<{ tasks: TaskItem[]; done: TaskItem[] }>(`/api/areas/${area}`);
  const [showDone, setShowDone] = useState(false);
  const icons = useIcons();
  if (!AREAS.includes(area)) return null;
  const open = (data?.tasks ?? []).filter((t) => t.status === 'open');
  const waiting = (data?.tasks ?? []).filter((t) => t.status === 'waiting');
  const someday = (data?.tasks ?? []).filter((t) => t.status === 'someday');
  return (
    <div className="page narrow">
      <PageHeader
        back={{ to: '/tasks', label: 'Tasks' }}
        title={
          <h1 className="title with-icon">
            <Icon name={icons.area(area)} size={28} stroke={1.5} /> {AREA_LABEL[area]}
          </h1>
        }
        aside={
          area === 'work' && (
            <Link to="/numbers" className="tag-link">
              <Icon name="hash" size={13} /> A-numbers
            </Link>
          )
        }
      />
      <section className="section">
        <h2 className="h2">
          Open <span className="count">{open.length || ''}</span>
        </h2>
        {data && <ItemList items={open} showArea={false} reorderable />}
        <AddTask defaults={{ area }} placeholder="Add a task" />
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
          <button className="h2" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone}>
            Done <span className="count">{data.done.length}</span>
          </button>
          {showDone && <ItemList items={data.done} showArea={false} />}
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

/* ---------- A-numbers ---------- */

export function NumbersPage() {
  const { data } = useApi<{ next: string; items: TaskItem[] }>('/api/numbers');
  const act = useAct();
  const ui = useUI();
  const [q, setQ] = useState('');
  const [editingNext, setEditingNext] = useState(false);
  const [next, setNext] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.items ?? []).filter((t) => !s || t.number!.toLowerCase().includes(s) || t.title.toLowerCase().includes(s));
  }, [data, q]);

  return (
    <div className="page narrow">
      <PageHeader back={{ to: '/tasks', label: 'Tasks' }} title="A-numbers" />

      <div className="card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 160 }}>
          <p className="eyebrow">Next number</p>
          {!editingNext ? (
            <p style={{ fontSize: 22, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{data?.next ?? ' '}</p>
          ) : (
            <form
              className="field-row"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await act({ path: '/api/numbers/next', method: 'PUT', body: { next } });
                  setEditingNext(false);
                  ui.toast('Next number updated');
                } catch (err) {
                  ui.toast((err as Error).message);
                }
              }}
            >
              <input className="input" style={{ width: 140 }} autoFocus value={next} onChange={(e) => setNext(e.target.value)} aria-label="Next number" />
              <button className="btn sm primary" type="submit">
                Save
              </button>
              <button className="btn sm ghost" type="button" onClick={() => setEditingNext(false)}>
                Cancel
              </button>
            </form>
          )}
        </div>
        {!editingNext && (
          <button
            className="btn sm"
            onClick={() => {
              setNext(data?.next ?? '');
              setEditingNext(true);
            }}
          >
            <Icon name="edit" size={14} /> Change
          </button>
        )}
      </div>

      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a number or title" aria-label="Find a number or title" />

      <ul className="rows">
        {list.map((t) => (
          <li key={t.id} className="row" style={{ alignItems: 'center' }}>
            <NumberEditor task={t} compact />
            <button className="row-main" onClick={() => ui.openItem(t)}>
              <span className={`row-title${t.status === 'done' ? ' faint' : ''}`}>{t.title}</span>
              <span className="subline">
                {t.status !== 'open' && <span>{t.status === 'done' ? 'Done' : t.status === 'waiting' ? 'Waiting' : t.status === 'someday' ? 'Someday' : 'Dropped'}</span>}
                {t.area && t.area !== 'work' && <span>{AREA_LABEL[t.area]}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {data && !list.length && <p className="empty">{q ? 'No matches.' : 'No numbers yet. Add a work task and it gets the next one.'}</p>}
    </div>
  );
}
