import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { friendlyDate, today, useAct, useApi, useRemove } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { Check } from '../components/Items';
import { NoteEditor } from '../components/OutlineEditor';
import type { ListItemT } from './Hobbies';
import { useUI } from '../ui';

type Person = {
  id: string;
  name: string;
  kind: 'work' | 'personal';
  body: string;
  /** YYYY-MM-DD, or --MM-DD when the year isn't known. */
  birthday: string | null;
  title: string | null;
  company: string | null;
};

/* ---------- Birthdays ---------- */

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'short' }));

function parseBirthday(b: string | null) {
  if (!b) return { y: '', m: '', d: '' };
  const y = b.slice(0, b.length - 6);
  return { y: y === '-' ? '' : y, m: String(Number(b.slice(-5, -3))), d: String(Number(b.slice(-2))) };
}

function daysIn(m: string, y: string) {
  return new Date(Date.UTC(/^\d{4}$/.test(y) ? Number(y) : 2000, Number(m), 0)).getUTCDate();
}

/** Days until the next birthday, and the age then when the year is known. Feb 29 falls on Feb 28 in other years. */
function nextBirthday(b: string) {
  const { y, m, d } = parseBirthday(b);
  const [ty, tm, td] = today().split('-').map(Number);
  const now = Date.UTC(ty, tm - 1, td);
  const on = (year: number) => Date.UTC(year, Number(m) - 1, Math.min(Number(d), daysIn(m, String(year))));
  let year = ty;
  if (on(year) < now) year++;
  return { days: Math.round((on(year) - now) / 86_400_000), turns: y ? year - Number(y) : null };
}

function untilLabel(days: number) {
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
}

function BirthdayInput({ value, onChange }: { value: string | null; onChange: (b: string | null) => void }) {
  const [parts, setParts] = useState(() => parseBirthday(value));
  useEffect(() => setParts(parseBirthday(value)), [value]);
  const commit = (next: { y: string; m: string; d: string }) => {
    setParts(next);
    if (!next.m || !next.d) {
      if (value) onChange(null);
      return;
    }
    const mm = next.m.padStart(2, '0');
    const dd = next.d.padStart(2, '0');
    const b = /^\d{4}$/.test(next.y) ? `${next.y}-${mm}-${dd}` : `--${mm}-${dd}`;
    if (b !== value) onChange(b);
  };
  const { y, m, d } = parts;
  const last = m ? daysIn(m, y) : 31;
  const info = value ? nextBirthday(value) : null;
  return (
    <div className="field-row birthday">
      <select
        className="input"
        value={m}
        aria-label="Birthday month"
        onChange={(e) => commit({ y, m: e.target.value, d: d && e.target.value && Number(d) > daysIn(e.target.value, y) ? String(daysIn(e.target.value, y)) : d })}
      >
        <option value="">Month</option>
        {MONTHS.map((label, i) => (
          <option key={label} value={String(i + 1)}>
            {label}
          </option>
        ))}
      </select>
      <select className="input" value={d} aria-label="Birthday day" onChange={(e) => commit({ y, m, d: e.target.value })}>
        <option value="">Day</option>
        {Array.from({ length: last }, (_, i) => (
          <option key={i} value={String(i + 1)}>
            {i + 1}
          </option>
        ))}
      </select>
      <input
        className="input year"
        inputMode="numeric"
        placeholder="Year"
        aria-label="Birthday year (optional)"
        value={y}
        onChange={(e) => setParts({ ...parts, y: e.target.value.replace(/\D/g, '').slice(0, 4) })}
        onBlur={() => commit(parts)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {info && (
        <span className="small muted">
          {untilLabel(info.days).replace(/^./, (c) => c.toUpperCase())}
          {info.turns !== null && ` · turns ${info.turns}`}
        </span>
      )}
    </div>
  );
}

export function PeoplePage() {
  const { data } = useApi<Person[]>('/api/people');
  const { data: gifts } = useApi<{ personId: string }[]>('/api/gifts');
  const act = useAct();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'work' | 'personal'>('work');
  // The + rings and New menu land here with ?new=1, ready to type a name.
  const [params] = useSearchParams();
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
        <input className="input" style={{ flex: '1 1 220px' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a person" aria-label="Name" autoFocus={params.get('new') === '1'} />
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
                const role = p.kind === 'work' ? [p.title, p.company].filter(Boolean).join(' · ') : '';
                const bday = p.birthday ? nextBirthday(p.birthday) : null;
                const notes = [bday && bday.days <= 14 ? `Birthday ${untilLabel(bday.days)}` : '', g > 0 ? `${g} gift ${g === 1 ? 'idea' : 'ideas'}` : '']
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <li key={p.id}>
                    <Link to={`/people/${p.id}`} className="row">
                      <span className="person-main">
                        <span className="row-title">{p.name}</span>
                        {role && <span className="small muted">{role}</span>}
                      </span>
                      {notes && <span className="small muted">{notes}</span>}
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
        <div className="person-fields">
          {p.kind === 'work' && (
            <>
              <label className="field">
                <span className="label">Title</span>
                <input
                  key={`title-${p.title}`}
                  className="input"
                  defaultValue={p.title ?? ''}
                  placeholder="Project manager"
                  onBlur={(e) => e.target.value.trim() !== (p.title ?? '') && save({ title: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
              </label>
              <label className="field">
                <span className="label">Company</span>
                <input
                  key={`company-${p.company}`}
                  className="input"
                  defaultValue={p.company ?? ''}
                  placeholder="Company"
                  onBlur={(e) => e.target.value.trim() !== (p.company ?? '') && save({ company: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
              </label>
            </>
          )}
          <div className="field wide">
            <span className="label">Birthday</span>
            <BirthdayInput value={p.birthday} onChange={(birthday) => save({ birthday })} />
          </div>
        </div>
      </div>

      <NoteEditor key={p.id} value={p.body} onSave={(body) => save({ body })} foldKey={`person:${p.id}`} placeholder="Notes" minHeight={120} />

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
            nav('/people');
            remove(`/api/people/${p.id}`, p.id, `Removed ${p.name}`).catch(() => ui.toast(`Couldn't remove ${p.name}. Try again.`));
          }}
        >
          <Icon name="trash" size={14} /> Remove
        </button>
      </div>
    </div>
  );
}
