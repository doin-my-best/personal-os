import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { newId, useAct, useApi, useRemove } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { Check } from '../components/Items';
import { useIcons } from '../settings';
import { useUI } from '../ui';
import './hobbies.css';

export type ListItemT = { id: string; title: string; done: boolean; listId: string };
export type ListT = { id: string; name: string; section: string; items: ListItemT[] };

const byTitle = (a: ListItemT, b: ListItemT) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });

function remembered(): string | null {
  try {
    return localStorage.getItem('pos-hobby-list');
  } catch {
    return null;
  }
}

/**
 * Hobbies is for using your lists: one list at a time, A to Z. Add something, tap it to rename, check it off
 * when you've read, watched, or played it. Making, renaming, reordering, and deleting lists lives in
 * Settings → Hobbies.
 */
export function HobbiesPage() {
  const { data } = useApi<ListT[]>('/api/lists?section=hobbies');
  const icons = useIcons();
  const [sel, setSel] = useState<string | null>(remembered);
  const list = data?.find((l) => l.id === sel) ?? data?.[0];
  useEffect(() => {
    if (!list) return;
    try {
      localStorage.setItem('pos-hobby-list', list.id);
    } catch {}
  }, [list?.id]);

  return (
    <div className="page narrow">
      <PageHeader
        title="Hobbies"
        actions={
          <Link to="/settings/lists" className="link-btn small muted manage-lists">
            Manage lists
          </Link>
        }
      />
      <div className="list-tabs" role="tablist" aria-label="Lists">
        {(data ?? []).map((l) => (
          <button key={l.id} role="tab" aria-selected={l.id === list?.id} className={`list-tab${l.id === list?.id ? ' on' : ''}`} onClick={() => setSel(l.id)}>
            <Icon name={icons.list(l)} size={16} />
            {l.name}
            <span className="n">{l.items.filter((i) => !i.done).length || ''}</span>
          </button>
        ))}
      </div>
      {data && !data.length && (
        <p className="empty">
          No lists yet. <Link to="/settings/lists">Make your first one</Link> for books, shows, games, or anything you love.
        </p>
      )}
      {list && <SimpleList key={list.id} list={list} />}
    </div>
  );
}

function SimpleList({ list }: { list: ListT }) {
  const act = useAct();
  const remove = useRemove();
  const ui = useUI();
  const [v, setV] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [showDone, setShowDone] = useState(false);
  const open = useMemo(() => list.items.filter((i) => !i.done).sort(byTitle), [list.items]);
  const finished = useMemo(() => list.items.filter((i) => i.done).sort(byTitle), [list.items]);

  const rename = (id: string) => {
    const title = draft.trim();
    setEditing(null);
    if (title) void act({ path: `/api/list-items/${id}`, method: 'PATCH', body: { title } }).catch(() => {});
  };
  const toggle = (i: ListItemT) => void act({ path: `/api/list-items/${i.id}`, method: 'PATCH', body: { done: !i.done } }).catch(() => {});

  const row = (i: ListItemT) => (
    <li key={i.id}>
      <div className={`row list-row${i.done ? ' is-done' : ''}`}>
        <Check on={i.done} onClick={() => toggle(i)} label={i.done ? `Put ${i.title} back on ${list.name}` : `Done with ${i.title}`} />
        {editing === i.id ? (
          <form
            style={{ flex: 1 }}
            onSubmit={(e) => {
              e.preventDefault();
              rename(i.id);
            }}
          >
            <input className="input bare" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => rename(i.id)} aria-label="Rename" />
          </form>
        ) : (
          <button
            className="row-title"
            style={{ textAlign: 'left' }}
            onClick={() => {
              setDraft(i.title);
              setEditing(i.id);
            }}
          >
            {i.title}
          </button>
        )}
        <button className="icon-btn" aria-label={`Remove ${i.title}`} onClick={() => remove(`/api/list-items/${i.id}`, i.id, `Removed ${i.title}`).catch(() => ui.toast("Couldn't remove that. Try again."))}>
          <Icon name="x" size={14} />
        </button>
      </div>
    </li>
  );

  return (
    <section className="card simple-list">
      <form
        className="add-row"
        onSubmit={(e) => {
          e.preventDefault();
          const title = v.trim();
          if (!title) return;
          setV('');
          void act({ path: `/api/lists/${list.id}/items`, body: { id: newId(), title } }).catch(() => ui.toast("That didn't save. Try again in a moment."));
        }}
      >
        <Icon name="plus" size={18} />
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          onBlur={(e) => v.trim() && e.currentTarget.form?.requestSubmit()}
          onKeyDown={(e) => e.key === 'Escape' && setV('')}
          placeholder={`Add to ${list.name}`}
          aria-label={`Add to ${list.name}`}
        />
      </form>
      {!open.length && <p className="empty">{finished.length ? 'All caught up. Add what’s next above.' : 'Nothing here yet. Add the first one above.'}</p>}
      <ul className="rows">{open.map(row)}</ul>
      {finished.length > 0 && (
        <>
          <button type="button" className="link-btn small muted hobby-done-toggle" aria-expanded={showDone} onClick={() => setShowDone((x) => !x)}>
            Finished · {finished.length} <Icon name="chevron" size={12} className={showDone ? 'turn-down' : undefined} />
          </button>
          {showDone && <ul className="rows">{finished.map(row)}</ul>}
        </>
      )}
    </section>
  );
}
