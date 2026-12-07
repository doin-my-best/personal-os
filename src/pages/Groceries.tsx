import { useMemo, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { newId, useAct, useApi, useRemove } from '../api';
import { Check } from '../components/Items';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { useUI } from '../ui';
import type { ListItemT, ListT } from './Hobbies';
import './groceries.css';

/** The grocery list is the "home" list named Groceries (or the first home list, if it was renamed). */
export const groceriesOf = (lists: ListT[] | undefined) => lists?.find((l) => l.name.toLowerCase() === 'groceries') ?? lists?.[0];

/** How the More card sums it up. */
export function groceriesNote(lists: ListT[] | undefined) {
  const g = groceriesOf(lists);
  if (!g) return 'Your shopping list';
  const n = g.items.filter((i) => !i.done).length;
  return n ? `${n} to get` : 'All set';
}

const byTitle = (a: ListItemT, b: ListItemT) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });

/* ---------- Groceries: its own page, a plain shopping list ---------- */

export function GroceriesPage() {
  const { data } = useApi<ListT[]>('/api/lists?section=home');
  const act = useAct();
  const remove = useRemove();
  const ui = useUI();
  const list = groceriesOf(data);
  const [v, setV] = useState('');
  const toGet = useMemo(() => (list?.items ?? []).filter((i) => !i.done).sort(byTitle), [list?.items]);
  const got = useMemo(() => (list?.items ?? []).filter((i) => i.done).sort(byTitle), [list?.items]);

  const add = async (title: string) => {
    // The list is made on first use if it isn't there (an account that cleared it out, say).
    let id = list?.id;
    if (!id) {
      id = newId();
      void act({ path: '/api/lists', body: { id, name: 'Groceries', section: 'home' } }).catch(() => {});
    }
    void act({ path: `/api/lists/${id}/items`, body: { id: newId(), title } }).catch(() => ui.toast("That didn't save. Try again in a moment."));
  };
  const toggle = (i: ListItemT) => void act({ path: `/api/list-items/${i.id}`, method: 'PATCH', body: { done: !i.done } }).catch(() => {});

  const row = (i: ListItemT) => (
    <li key={i.id}>
      <div className={`row list-row${i.done ? ' is-done' : ''}`}>
        <Check on={i.done} square onClick={() => toggle(i)} label={i.done ? `Put ${i.title} back on the list` : `Got ${i.title}`} />
        <span className="row-title">{i.title}</span>
        <button className="icon-btn" aria-label={`Remove ${i.title}`} onClick={() => remove(`/api/list-items/${i.id}`, i.id, `Removed ${i.title}`).catch(() => ui.toast("Couldn't remove that. Try again."))}>
          <Icon name="x" size={14} />
        </button>
      </div>
    </li>
  );

  return (
    <div className="page narrow groceries">
      <PageHeader back={{ to: '/more', label: 'More' }} title="Groceries" />
      <form
        className="add-row grocery-add"
        onSubmit={(e) => {
          e.preventDefault();
          const title = v.trim();
          if (!title) return;
          setV('');
          void add(title);
        }}
      >
        <Icon name="plus" size={18} />
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setV('')}
          placeholder="Add to the list"
          aria-label="Add to the grocery list"
          enterKeyHint="done"
        />
      </form>
      <section className="section">
        <h2 className="h2">
          To get <span className="count">{toGet.length || ''}</span>
        </h2>
        {data && !toGet.length && <p className="empty">{got.length ? 'All set. Nice shopping.' : 'Nothing on the list yet. Add what you need above.'}</p>}
        <ul className="rows">{toGet.map(row)}</ul>
      </section>
      {got.length > 0 && (
        <section className="section">
          <h2 className="h2">
            Got it <span className="count">{got.length}</span>
            <span className="grow" />
            <button className="btn ghost sm" onClick={() => list && void act({ path: `/api/lists/${list.id}/clear-done` }).catch(() => {})}>
              Clear checked
            </button>
          </h2>
          <ul className="rows">{got.map(row)}</ul>
        </section>
      )}
    </div>
  );
}

/** Old /lists/:id links: Groceries goes to its page, a hobby list opens on Hobbies. */
export function ListRedirect() {
  const { id } = useParams();
  const { data } = useApi<ListT[]>('/api/lists');
  if (!data) return null;
  const list = data.find((l) => l.id === id);
  if (list && list.section !== 'home') {
    try {
      localStorage.setItem('pos-hobby-list', list.id);
    } catch {}
    return <Navigate to="/hobbies" replace />;
  }
  return <Navigate to="/groceries" replace />;
}
