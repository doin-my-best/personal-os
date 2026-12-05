import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { friendlyDate, useAct, useApi, useRemove } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { Check } from '../components/Items';
import { MarkdownEditor } from '../components/LiveEditor';
import type { ListItemT } from './Hobbies';
import { useUI } from '../ui';

type Person = { id: string; name: string; kind: 'work' | 'personal'; body: string };

export function PeoplePage() {
  const { data } = useApi<Person[]>('/api/people');
  const { data: gifts } = useApi<{ personId: string }[]>('/api/gifts');
  const act = useAct();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'work' | 'personal'>('work');
  const groups: ['work' | 'personal', string][] = [
    ['work', 'Work'],
    ['personal', 'Personal'],
  ];
  return (
    <div className="page narrow">
      <PageHeader title="People" />
      <form
        className="field-row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const p = await act({ path: '/api/people', body: { name: name.trim(), kind } });
          setName('');
          nav(`/people/${p.id}`);
        }}
      >
        <input className="input" style={{ flex: '1 1 220px' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a person" aria-label="Name" />
        <div className="seg" role="group" aria-label="Kind">
          {groups.map(([k, l]) => (
            <button key={k} type="button" className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
      </form>
      {groups.map(([k, label]) => {
        const list = (data ?? []).filter((p) => p.kind === k);
        if (!list.length) return null;
        return (
          <section key={k} className="section">
            <h2 className="h2">
              {label} <span className="count">{list.length}</span>
            </h2>
            <ul className="rows">
              {list.map((p) => {
                const g = (gifts ?? []).filter((x) => x.personId === p.id).length;
                return (
                  <li key={p.id}>
                    <Link to={`/people/${p.id}`} className="row">
                      <span className="row-title" style={{ flex: 1 }}>
                        {p.name}
                      </span>
                      {g > 0 && (
                        <span className="small muted">
                          {g} gift {g === 1 ? 'idea' : 'ideas'}
                        </span>
                      )}
                      <Icon name="chevron" size={14} className="faint" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {data && !data.length && <p className="empty">No one yet.</p>}
    </div>
  );
}

type PersonDetail = {
  person: Person;
  meetings: { id: string; title: string; date: string | null }[];
  backlinks: { id: string; kind: string; title: string; date: string | null }[];
  gifts: { listId: string | null; items: ListItemT[] };
};

export function PersonPage() {
  const { id } = useParams();
  const { data } = useApi<PersonDetail>(`/api/people/${id}`);
  const act = useAct();
  const remove = useRemove();
  const ui = useUI();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [gift, setGift] = useState('');
  useEffect(() => setName(data?.person.name ?? ''), [data?.person.name]);
  if (!data) return null;
  const p = data.person;
  const save = (body: Record<string, unknown>) => act({ path: `/api/people/${p.id}`, method: 'PATCH', body });

  return (
    <div className="page narrow">
      <div className="head-group">
        <PageHeader
          back={{ to: '/people', label: 'People' }}
          title={
            <input
              className="title-input"
              value={name}
              aria-label="Name"
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name !== p.name && save({ name: name.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          }
        />
        <div className="field-row">
          <div className="seg" role="group" aria-label="Kind">
            {(['work', 'personal'] as const).map((k) => (
              <button key={k} className={p.kind === k ? 'on' : ''} onClick={() => save({ kind: k })}>
                {k === 'work' ? 'Work' : 'Personal'}
              </button>
            ))}
          </div>
          {p.kind === 'work' && (
            <button className="btn sm" onClick={() => nav(`/notes/new?kind=meeting&personId=${p.id}`)}>
              <Icon name="calendar" size={14} /> New meeting
            </button>
          )}
        </div>
      </div>

      <MarkdownEditor value={p.body} onSave={(body) => save({ body })} placeholder="Notes" minHeight={120} />

      {(p.kind === 'personal' || data.gifts.items.length > 0) && (
        <section className="section">
          <h2 className="h2">
            Gift ideas <span className="count">{data.gifts.items.filter((i) => !i.done).length || ''}</span>
          </h2>
          <ul className="rows">
            {data.gifts.items.map((i) => (
              <li key={i.id}>
                <div className={`row list-row${i.done ? ' is-done' : ''}`}>
                  <Check
                    on={i.done}
                    square
                    onClick={() => act({ path: `/api/list-items/${i.id}`, method: 'PATCH', body: { done: !i.done } })}
                    label={i.done ? `Mark ${i.title} not given` : `Mark ${i.title} given`}
                  />
                  <span className="row-title" style={{ flex: 1 }}>
                    {i.title}
                  </span>
                  <button className="icon-btn" aria-label={`Delete ${i.title}`} onClick={() => remove(`/api/list-items/${i.id}`, i.id).catch(() => ui.toast("Couldn't delete that. Try again."))}>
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
              if (!gift.trim()) return;
              const title = gift.trim();
              setGift('');
              await act({ path: `/api/people/${p.id}/gifts`, body: { title } });
            }}
          >
            <Icon name="plus" size={18} />
            <input value={gift} onChange={(e) => setGift(e.target.value)} placeholder="Add a gift idea" aria-label="Add a gift idea" />
          </form>
        </section>
      )}

      {data.meetings.length > 0 && (
        <section className="section">
          <h2 className="h2">
            Meetings <span className="count">{data.meetings.length}</span>
          </h2>
          <ul className="rows">
            {data.meetings.map((m) => (
              <li key={m.id}>
                <Link to={`/notes/${m.id}`} className="row">
                  <Icon name="calendar" size={16} />
                  <span style={{ flex: 1 }}>{m.title || 'Meeting'}</span>
                  {m.date && <span className="small muted">{friendlyDate(m.date)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.backlinks.length > 0 && (
        <section className="section">
          <h2 className="h2">Mentioned in</h2>
          <ul className="rows">
            {data.backlinks.map((b) => (
              <li key={b.id}>
                <Link to={b.kind === 'daily' ? `/daily/${b.date}` : `/notes/${b.id}`} className="row">
                  <Icon name="notes" size={16} />
                  <span style={{ flex: 1 }}>{b.title || b.date}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div>
        <button
          className="btn ghost danger sm"
          onClick={async () => {
            if (!confirm(`Remove ${p.name}?`)) return;
            nav('/people');
            remove(`/api/people/${p.id}`, p.id).catch(() => ui.toast(`Couldn't remove ${p.name}. Try again.`));
          }}
        >
          <Icon name="trash" size={14} /> Remove
        </button>
      </div>
    </div>
  );
}
