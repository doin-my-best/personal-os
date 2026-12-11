import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { newId, useAct, useApi, useRemove } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { useHeroTarget } from '../lib/grow';
import { useIcons } from '../settings';
import { useUI } from '../ui';
import './hobbies.css';

export type ListItemT = { id: string; title: string; done: boolean; listId: string };
export type ListT = { id: string; name: string; section: string; items: ListItemT[] };

/** How a title files: without a leading "The", "A", or "An", so The Bear sits under B. */
const sortKey = (title: string) => title.trim().replace(/^(the|an|a)\s+/i, '').replace(/^["'“‘(]+/, '');
const byTitle = (a: ListItemT, b: ListItemT) => sortKey(a.title).localeCompare(sortKey(b.title), undefined, { sensitivity: 'base', numeric: true });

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
  // Opened from a square on Today, this page is what the square grows into.
  const hero = useHeroTarget<HTMLDivElement>('hobbies');
  // The chosen list's tab is always in view, even when it's far along the strip (say, opened from Today).
  const strip = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    const tab = strip.current?.querySelector<HTMLElement>('.list-tab.on');
    if (!tab || !strip.current) return;
    const s = strip.current;
    const left = tab.offsetLeft - (s.clientWidth - tab.offsetWidth) / 2;
    s.scrollTo({ left: Math.max(0, left), behavior: first.current ? 'auto' : 'smooth' });
    first.current = false;
  }, [list?.id, data?.length]);

  return (
    <div className="page narrow" ref={hero}>
      <PageHeader
        title="Hobbies"
        actions={
          <Link to="/settings/lists" className="link-btn small muted manage-lists">
            Manage lists
          </Link>
        }
      />
      <div className="list-tabs" role="tablist" aria-label="Lists" ref={strip}>
        {(data ?? []).map((l) => (
          <button key={l.id} role="tab" aria-selected={l.id === list?.id} className={`list-tab${l.id === list?.id ? ' on' : ''}`} onClick={() => setSel(l.id)}>
            <Icon name={icons.list(l)} size={16} />
            {l.name}
            <span className="n">{l.items.length || ''}</span>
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
  // A plain list, A to Z. Nothing gets checked off; the x takes an item away.
  const items = useMemo(() => [...list.items].sort(byTitle), [list.items]);

  const rename = (id: string) => {
    const title = draft.trim();
    setEditing(null);
    if (title) void act({ path: `/api/list-items/${id}`, method: 'PATCH', body: { title } }).catch(() => {});
  };

  const row = (i: ListItemT) => (
    <li key={i.id}>
      <div className="row list-row">
        <span className="list-bullet" aria-hidden="true" />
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
      {!items.length && <p className="empty">Nothing here yet. Add the first one above.</p>}
      <ul className="rows">{items.map(row)}</ul>
    </section>
  );
}
