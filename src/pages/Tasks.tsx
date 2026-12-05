import { type CSSProperties, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { type Item, type TaskItem, addDays, friendlyDate, nextWeekday, patchItem, today, useAct, useApi } from '../api';
import { NumberEditor, TaskDetail } from '../components/ItemDrawer';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, Check, ItemList, TitleText } from '../components/Items';
import { useAreas } from '../areas';
import { AreaTag } from '../components/AreaTag';
import { useIcons } from '../settings';
import { useUI } from '../ui';
import { ListCard, type ListT } from './Hobbies';
import { type NoteRow, NoteRowLink } from './Notes';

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
                  {item.area && !item.parentId && <AreaTag id={item.area} />}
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
  const areas = useAreas();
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
        {areas.areas.flatMap((a, i) => {
          const card = (
            <Link key={a.id} to={`/tasks/${a.id}`} className="area-card" style={{ '--area': a.color } as CSSProperties}>
              <Icon name={areas.icon(a.id)} size={22} className="area-icon" />
              <span className="area-name">{a.name}</span>
              <span className="small muted">
                {a.open} open{a.notes ? ` · ${a.notes} note${a.notes === 1 ? '' : 's'}` : ''}
              </span>
            </Link>
          );
          // Groceries sits second, right after the first area.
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

/* ---------- Area: its tasks and its notes ---------- */

export function AreaPage() {
  const id = useParams().area!;
  const areas = useAreas();
  const a = areas.get(id);
  const missing = !areas.isLoading && !a;
  const { data } = useApi<{ tasks: TaskItem[]; done: TaskItem[] }>(missing ? null : `/api/areas/${id}`);
  const notes = useApi<{ items: NoteRow[]; hasMore: boolean }>(missing ? null : `/api/notes?kind=note&area=${encodeURIComponent(id)}&limit=100`);
  const [params, setParams] = useSearchParams();
  const tab = params.get('view') === 'notes' ? 'notes' : 'tasks';
  const setTab = (v: 'tasks' | 'notes') => setParams(v === 'notes' ? { view: 'notes' } : {}, { replace: true });
  const [showDone, setShowDone] = useState(false);
  const nav = useNavigate();

  if (missing)
    return (
      <div className="page narrow">
        <PageHeader back={{ to: '/tasks', label: 'Tasks' }} title="Area not found" />
        <p className="empty">This area was removed or renamed. Its tasks and notes moved when it was removed.</p>
      </div>
    );
  const open = (data?.tasks ?? []).filter((t) => t.status === 'open');
  const waiting = (data?.tasks ?? []).filter((t) => t.status === 'waiting');
  const someday = (data?.tasks ?? []).filter((t) => t.status === 'someday');
  const noteList = notes.data?.items ?? [];
  const taskCount = data ? data.tasks.length : (a?.open ?? 0);
  const noteCount = notes.data ? noteList.length + (notes.data.hasMore ? 1 : 0) : (a?.notes ?? 0);
  const newTask = () => {
    setTab('tasks');
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.area-tasks .add-row input')?.focus());
  };
  const newNote = () => nav(`/notes/new?area=${encodeURIComponent(id)}`);

  return (
    <div className="page area-page" style={a ? ({ '--area': a.color } as CSSProperties) : undefined}>
      <PageHeader
        back={{ to: '/tasks', label: 'Tasks' }}
        title={
          <h1 className="title with-icon">
            <Icon name={areas.icon(id)} size={28} stroke={1.5} className="area-title-icon" /> {a?.name ?? ''}
          </h1>
        }
        aside={
          a?.numbered && (
            <Link to="/numbers" className="tag-link">
              <Icon name="hash" size={13} /> A-numbers
            </Link>
          )
        }
        actions={
          <>
            <button className="btn phone-only" onClick={tab === 'notes' ? newNote : newTask}>
              <Icon name="plus" size={16} /> New {tab === 'notes' ? 'note' : 'task'}
            </button>
            <button className="btn wide-only" onClick={newTask}>
              <Icon name="plus" size={16} /> Task
            </button>
            <button className="btn wide-only" onClick={newNote}>
              <Icon name="plus" size={16} /> Note
            </button>
          </>
        }
      />
      <div className="seg area-switch" role="tablist" aria-label="Show">
        <button role="tab" aria-selected={tab === 'tasks'} className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}>
          Tasks <span className="count">{taskCount}</span>
        </button>
        <button role="tab" aria-selected={tab === 'notes'} className={tab === 'notes' ? 'on' : ''} onClick={() => setTab('notes')}>
          Notes <span className="count">{noteCount}{notes.data?.hasMore ? '+' : ''}</span>
        </button>
      </div>
      <div className="area-split" data-tab={tab}>
        <div className="area-tasks">
          <section className="section">
            <h2 className="h2">
              Open <span className="count">{open.length || ''}</span>
            </h2>
            {data && <ItemList items={open} showArea={false} reorderable />}
            <AddTask defaults={{ area: id }} placeholder="Add a task" />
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
        <div className="area-notes">
          <section className="section">
            <h2 className="h2">
              Notes <span className="count">{noteList.length || ''}</span>
            </h2>
            {notes.data && !noteList.length && <p className="empty">No notes in {a?.name ?? 'this area'} yet.</p>}
            <ul className="rows">
              {noteList.map((n) => (
                <li key={n.id}>
                  <NoteRowLink n={n} showArea={false} />
                </li>
              ))}
            </ul>
            <button className="add-row" onClick={newNote}>
              <Icon name="plus" size={18} />
              <span className="muted">New note</span>
            </button>
            {notes.data?.hasMore && (
              <Link to="/notes" className="small muted">
                More in Notes
              </Link>
            )}
          </section>
        </div>
      </div>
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
                {t.area && <AreaTag id={t.area} />}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {data && !list.length && <p className="empty">{q ? 'No matches.' : 'No numbers yet. Add a work task and it gets the next one.'}</p>}
    </div>
  );
}
