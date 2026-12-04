import { useState } from 'react';
import { useAct, useApi } from '../api';
import { Icon } from '../components/Icon';
import { Check } from '../components/Items';

export type ListItemT = { id: string; title: string; done: boolean; listId: string };
export type ListT = { id: string; name: string; section: string; items: ListItemT[] };

export function HobbiesPage() {
  const { data } = useApi<ListT[]>('/api/lists?section=hobbies');
  return (
    <div className="page">
      <header className="page-head">
        <h1 className="title">Hobbies</h1>
        <NewList section="hobbies" />
      </header>
      <div className="grid-cards">
        {(data ?? []).map((l) => (
          <ListCard key={l.id} list={l} card />
        ))}
      </div>
    </div>
  );
}

function NewList({ section }: { section: string }) {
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
        if (name.trim()) await act({ path: '/api/lists', body: { name: name.trim(), section } });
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

export function ListCard({ list, card }: { list: ListT; card?: boolean }) {
  const act = useAct();
  const [v, setV] = useState('');
  const [showDone, setShowDone] = useState(false);
  const open = list.items.filter((i) => !i.done);
  const done = list.items.filter((i) => i.done);
  return (
    <section className={`list-card${card ? ' card' : ' section'}`}>
      <h2 className="h2">
        {list.name} <span className="count">{open.length || ''}</span>
        <span className="grow" />
        {list.name === 'Groceries' && done.length > 0 && (
          <button className="btn ghost sm" onClick={() => act({ path: `/api/lists/${list.id}/clear-done` })}>
            Clear checked
          </button>
        )}
      </h2>
      <ul className="rows">
        {[...open, ...(showDone ? done : [])].map((i) => (
          <li key={i.id}>
            <div className={`row${i.done ? ' is-done' : ''}`} style={{ minHeight: 40, padding: '7px 2px' }}>
              <Check
                on={i.done}
                square
                onClick={() => act({ path: `/api/list-items/${i.id}`, method: 'PATCH', body: { done: !i.done } })}
                label={i.done ? `Uncheck ${i.title}` : `Check off ${i.title}`}
              />
              <span className="row-title" style={{ flex: 1 }}>
                {i.title}
              </span>
              <button className="icon-btn" aria-label={`Delete ${i.title}`} onClick={() => act({ path: `/api/list-items/${i.id}`, method: 'DELETE' })}>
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
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder={`Add to ${list.name}`} aria-label={`Add to ${list.name}`} />
      </form>
      {done.length > 0 && list.name !== 'Groceries' && (
        <button className="small faint" style={{ alignSelf: 'flex-start', padding: '4px 2px' }} onClick={() => setShowDone((s) => !s)}>
          {showDone ? 'Hide finished' : `${done.length} finished`}
        </button>
      )}
    </section>
  );
}
