import { useEffect, useMemo, useState } from 'react';
import { useAct, useApi, useRemove, newId } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { Check } from '../components/Items';
import { useIcons } from '../settings';
import { useUI } from '../ui';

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

/** One list at a time, A to Z. Tap an item to rename it. */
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
      <PageHeader title="Hobbies" actions={<NewList section="hobbies" onCreated={setSel} />} />
      <div className="list-tabs" role="tablist" aria-label="Lists">
        {(data ?? []).map((l) => (
          <button key={l.id} role="tab" aria-selected={l.id === list?.id} className={`list-tab${l.id === list?.id ? ' on' : ''}`} onClick={() => setSel(l.id)}>
            <Icon name={icons.list(l)} size={16} />
            {l.name}
            <span className="n">{l.items.length || ''}</span>
          </button>
        ))}
      </div>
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
  const items = useMemo(() => [...list.items].sort(byTitle), [list.items]);

  const rename = async (id: string) => {
    const title = draft.trim();
    setEditing(null);
    if (title) await act({ path: `/api/list-items/${id}`, method: 'PATCH', body: { title } });
  };

  return (
    <section className="card simple-list">
      <form
        className="add-row"
        onSubmit={async (e) => {
          e.preventDefault();
          const title = v.trim();
          if (!title) return;
          setV('');
          await act({ path: `/api/lists/${list.id}/items`, body: { title } });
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
      {!items.length && <p className="empty">Nothing here yet. Add the first one below.</p>}
      <ul className="rows">
        {items.map((i) => (
          <li key={i.id}>
            <div className="row list-row">
              {editing === i.id ? (
                <form
                  style={{ flex: 1 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void rename(i.id);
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
              <button
                className="icon-btn"
                aria-label={`Remove ${i.title}`}
                onClick={() =>
                  remove(`/api/list-items/${i.id}`, i.id, `Removed ${i.title}`).catch(() => ui.toast("Couldn't remove that. Try again."))
                }
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="field-row" style={{ justifyContent: 'flex-end', paddingTop: 8 }}>
        <button
          className="btn ghost sm"
          onClick={async () => {
            const name = prompt('Rename list', list.name)?.trim();
            if (name && name !== list.name) await act({ path: `/api/lists/${list.id}`, method: 'PATCH', body: { name } });
          }}
        >
          Rename list
        </button>
        <button
          className="btn ghost sm danger"
          onClick={async () => {
            remove(`/api/lists/${list.id}`, list.id, `Deleted ${list.name}`).catch(() => ui.toast("Couldn't delete that list. Try again."));
          }}
        >
          Delete list
        </button>
      </div>
    </section>
  );
}

function NewList({ section, onCreated }: { section: string; onCreated?: (id: string) => void }) {
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  if (!open)
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        <Icon name="plus" size={16} /> New list
      </button>
    );
  return (
    <form
      className="field-row"
      onSubmit={async (e) => {
        e.preventDefault();
        if (name.trim()) {
          const id = newId();
          void act({ path: '/api/lists', body: { id, name: name.trim(), section } }).catch(() => {});
          onCreated?.(id);
        }
        setName('');
        setOpen(false);
      }}
    >
      <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="List name" style={{ width: 200 }} />
      <button className="btn primary" type="submit">
        Add
      </button>
    </form>
  );
}

/** A checklist card (Groceries on the Home page). */
export function ListCard({ list, hideTitle }: { list: ListT; hideTitle?: boolean }) {
  const act = useAct();
  const remove = useRemove();
  const ui = useUI();
  const icons = useIcons();
  const [v, setV] = useState('');
  const open = list.items.filter((i) => !i.done).sort(byTitle);
  const done = list.items.filter((i) => i.done);
  return (
    <section className="list-card section">
      <h2 className="h2">
        {!hideTitle && (
          <>
            <Icon name={icons.list(list)} size={15} /> {list.name}
          </>
        )}
        {hideTitle ? 'To get' : ''} <span className="count">{open.length || ''}</span>
        <span className="grow" />
        {done.length > 0 && (
          <button className="btn ghost sm" onClick={() => act({ path: `/api/lists/${list.id}/clear-done` })}>
            Clear checked
          </button>
        )}
      </h2>
      <ul className="rows">
        {[...open, ...done].map((i) => (
          <li key={i.id}>
            <div className={`row list-row${i.done ? ' is-done' : ''}`}>
              <Check
                on={i.done}
                square
                onClick={() => act({ path: `/api/list-items/${i.id}`, method: 'PATCH', body: { done: !i.done } })}
                label={i.done ? `Uncheck ${i.title}` : `Check off ${i.title}`}
              />
              <span className="row-title">{i.title}</span>
              <button
                className="icon-btn"
                aria-label={`Delete ${i.title}`}
                onClick={() => remove(`/api/list-items/${i.id}`, i.id).catch(() => ui.toast("Couldn't delete that. Try again."))}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="add-row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!v.trim()) return;
          const title = v.trim();
          setV('');
          await act({ path: `/api/lists/${list.id}/items`, body: { title } });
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
    </section>
  );
}
