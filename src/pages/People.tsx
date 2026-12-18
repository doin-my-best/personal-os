import { toBody } from '../lib/toBody';
import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { friendlyDate, today, useAct, useApi, useRemove, newId } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { NoteEditor } from '../components/NoteEditor';
import { useDismiss, useUI } from '../ui';
import { useAreas } from '../areas';
import { AreaChips, useAreaParam } from '../components/AreaFilter';
import { AreaChips as PickArea } from '../components/AreaPick';
import { PERSON_FIELDS, type PersonFieldKey, fieldsForArea, useSettings } from '../settings';
import { KeepInTouch, useCaughtUp } from '../features/people/keepInTouch';
import { Rolodex, RolodexHeading, fileLetter, rolodexKey } from '../features/people/Rolodex';
import '../features/people/people.css';

export type Person = {
  id: string;
  /** Display name, "First Last". */
  name: string;
  firstName: string;
  lastName: string | null;
  area: string | null;
  body: string;
  /** YYYY-MM-DD, or --MM-DD when the year isn't known. */
  birthday: string | null;
  title: string | null;
  /** Shown as Organization. */
  company: string | null;
  fields: {
    email?: string;
    phone?: string;
    address?: string;
    nickname?: string;
    pronouns?: string;
    howMet?: string;
    website?: string;
    partner?: string;
    kids?: string;
    dates?: { label: string; date: string }[];
  };
  keepInTouchWeeks: number | null;
  lastCaughtUp: string | null;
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

/** Past this many people, the list gets a filter box. */
const FILTER_AT = 12;
/** How many people before the Rolodex band shows up. */
const ROLODEX_AT = 8;

const fieldValue = (p: Person, key: PersonFieldKey): string => {
  if (key === 'title') return p.title ?? '';
  if (key === 'organization') return p.company ?? '';
  if (key === 'dates') return p.fields?.dates?.length ? 'set' : '';
  return (p.fields?.[key] as string | undefined) ?? '';
};

/** The body a field change saves as. */
const fieldPatch = (key: PersonFieldKey, value: string) =>
  key === 'title' ? { title: value } : key === 'organization' ? { organization: value } : { fields: { [key]: value } };

export function PeoplePage() {
  const { data } = useApi<Person[]>('/api/people');
  const areas = useAreas();
  const [q, setQ] = useState('');
  const [area, setArea] = useAreaParam();
  // The + rings and New menu land here with ?new=1.
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(params.get('new') === '1');
  useEffect(() => {
    if (params.get('new') === '1') {
      setAdding(true);
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.delete('new');
          return n;
        },
        { replace: true },
      );
    }
  }, [params, setParams]);
  const all = data ?? [];
  const needle = q.trim().toLowerCase();
  const inArea = area ? all.filter((p) => (area === 'none' ? !p.area : p.area === area)) : all;
  const list = (
    needle ? inArea.filter((p) => [p.name, p.title, p.company, p.fields?.nickname, p.fields?.email].some((x) => x?.toLowerCase().includes(needle))) : inArea
  )
    .slice()
    .sort((a, b) => rolodexKey(a).localeCompare(rolodexKey(b)));
  // The Rolodex shows once there are enough people to flip through, and steps aside while you search.
  const rolodex = list.length >= ROLODEX_AT && !needle;
  const present = new Set(list.map(fileLetter));
  const [letter, setLetter] = useState('');
  const current = letter && present.has(letter) ? letter : (list[0] ? fileLetter(list[0]) : 'A');
  return (
    <div className="page narrow">
      <PageHeader
        title="People"
        settings="/settings/people"
        actions={
          <button type="button" className="ph-add" onClick={() => setAdding(true)} aria-label="New person" title="New person">
            <Icon name="plus" size={18} stroke={2} />
          </button>
        }
      />
      <KeepInTouch />
      {all.length > 0 && <AreaChips value={area} onChange={setArea} />}
      {all.length > FILTER_AT && (
        <label className="people-filter">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find someone among ${all.length}`} aria-label="Find someone" />
        </label>
      )}
      {rolodex && <Rolodex present={present} current={current} onCurrent={setLetter} />}
      {list.length > 0 && (
        <ul className="rows section">
          {list.map((p, i) => {
            const role = [p.title, p.company].filter(Boolean).join(' · ');
            const bday = p.birthday ? nextBirthday(p.birthday) : null;
            const l = fileLetter(p);
            return (
              <Fragment key={p.id}>
              {rolodex && (i === 0 || fileLetter(list[i - 1]) !== l) && <RolodexHeading letter={l} />}
              <li>
                <Link to={`/people/${p.id}`} className="row">
                  <span className="person-dot" style={{ background: areas.color(p.area) }} title={areas.name(p.area)} aria-hidden="true" />
                  <span className="person-main">
                    <span className="row-title">{p.name}</span>
                    {role && <span className="small muted">{role}</span>}
                  </span>
                  {bday && bday.days <= 14 && <span className="small muted">Birthday {untilLabel(bday.days)}</span>}
                  <Icon name="chevron" size={14} className="faint" />
                </Link>
              </li>
              </Fragment>
            );
          })}
        </ul>
      )}
      {data && !all.length && <p className="empty">Add the people you work with and care about. Tap + to add someone.</p>}
      {data && all.length > 0 && !list.length && <p className="empty">{needle ? 'No one by that name yet.' : 'No one in this area yet.'}</p>}
      {adding && <NewPerson area={area && area !== 'none' ? area : null} onClose={() => setAdding(false)} />}
    </div>
  );
}

/* ---------- Adding someone ---------- */

/** "Mary Ann Smith" is Mary Ann, Smith; one word is a first name. Same rule as the server. */
export function splitName(name: string) {
  const n = name.trim().replace(/\s+/g, ' ');
  const at = n.lastIndexOf(' ');
  return at < 0 ? { first: n, last: '' } : { first: n.slice(0, at), last: n.slice(at + 1) };
}

/** A short sheet: first and last name, an area, then whatever details that area shows. */
export function NewPerson({
  area: area0,
  onClose,
  name = '',
  onCreated,
}: {
  area?: string | null;
  onClose: () => void;
  /** Typed somewhere else ("Pat Lee"): split into first and last to start. */
  name?: string;
  /** Instead of opening the new person's page, hand them back (pickers, mentions). */
  onCreated?: (p: { id: string; name: string }) => void;
}) {
  const start = splitName(name);
  const act = useAct();
  const ui = useUI();
  const nav = useNavigate();
  const { data: settings } = useSettings();
  const [first, setFirst] = useState(start.first);
  const [last, setLast] = useState(start.last);
  const [area, setArea] = useState<string | null>(area0 ?? null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  useDismiss(true, onClose);
  const shown = fieldsForArea(area, settings?.peopleFields).filter((k) => k !== 'dates');
  const missing = !first.trim() ? 'Add a first name.' : !area ? 'Pick an area.' : null;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (missing || !area) return;
    const id = newId();
    const fields: Record<string, string> = {};
    let title: string | undefined;
    let organization: string | undefined;
    for (const k of shown) {
      const v = vals[k]?.trim();
      if (!v) continue;
      if (k === 'title') title = v;
      else if (k === 'organization') organization = v;
      else fields[k] = v;
    }
    const body = {
      id,
      firstName: first.trim(),
      lastName: last.trim() || null,
      area,
      title,
      organization,
      fields,
    };
    act({ path: '/api/people', body }).catch((err) => ui.toast((err as Error).message));
    onClose();
    if (onCreated)
      onCreated({
        id,
        name: [first.trim(), last.trim()].filter(Boolean).join(' '),
      });
    else nav(`/people/${id}`);
  };
  return toBody(
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <form className="person-sheet" role="dialog" aria-modal="true" aria-labelledby="new-person-title" onSubmit={save}>
        <div className="person-sheet-head">
          <h2 id="new-person-title" className="sheet-title">
            <Icon name="user" size={17} /> New person
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="person-names">
          <label className="field">
            <span className="label">First name</span>
            <input className="input" value={first} onChange={(e) => setFirst(e.target.value)} autoFocus autoComplete="off" aria-required="true" />
          </label>
          <label className="field">
            <span className="label">Last name</span>
            <input className="input" value={last} onChange={(e) => setLast(e.target.value)} placeholder="Optional" autoComplete="off" />
          </label>
        </div>
        <div className="field">
          <span className="label">Area</span>
          <PickArea value={area} onPick={setArea} />
        </div>
        {shown.length > 0 && (
          <div className="person-fields">
            {shown.map((k) => {
              const f = PERSON_FIELDS.find((x) => x.key === k)!;
              return (
                <label key={k} className="field">
                  <span className="label">{f.label}</span>
                  <input
                    className="input"
                    type={f.type}
                    value={vals[k] ?? ''}
                    placeholder={f.placeholder}
                    onChange={(e) => setVals({ ...vals, [k]: e.target.value })}
                  />
                </label>
              );
            })}
          </div>
        )}
        {tried && missing && (
          <p className="small danger-text" role="alert">
            {missing}
          </p>
        )}
        <div className="person-sheet-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Add person
          </button>
        </div>
      </form>
    </>
  );
}

/* ---------- One person ---------- */

type PersonDetail = {
  person: Person;
  events: {
    id: string;
    title: string;
    date: string;
    startTime: string | null;
  }[];
  meetings: { id: string; title: string; date: string | null }[];
  backlinks: { id: string; kind: string; title: string; date: string | null }[];
};

const KEEP_CHOICES: { weeks: number | null; label: string }[] = [
  { weeks: null, label: 'Off' },
  { weeks: 1, label: 'Every week' },
  { weeks: 2, label: 'Every 2 weeks' },
  { weeks: 4, label: 'Every month' },
  { weeks: 8, label: 'Every 2 months' },
  { weeks: 12, label: 'Every 3 months' },
];

function TextField({
  label,
  value,
  type = 'text',
  placeholder,
  onSave,
}: {
  label: string;
  value: string;
  type?: string;
  placeholder?: string;
  onSave: (v: string) => void;
}) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input
        key={`${label}-${value}`}
        className="input"
        type={type}
        defaultValue={value}
        placeholder={placeholder || 'Optional'}
        onBlur={(e) => e.target.value.trim() !== value && onSave(e.target.value.trim())}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

/** Anniversaries and other dates worth remembering: a label and a date each. */
function DatesField({ value, onSave }: { value: { label: string; date: string }[]; onSave: (d: { label: string; date: string }[]) => void }) {
  const [label, setLabel] = useState('');
  const [date, setDate] = useState('');
  return (
    <div className="field wide">
      <span className="label">Important dates</span>
      {value.length > 0 && (
        <ul className="person-dates">
          {value.map((d, i) => (
            <li key={`${d.label}-${i}`}>
              <span>{d.label}</span>
              <span className="muted small">{friendlyDate(d.date)}</span>
              <button type="button" className="icon-btn" aria-label={`Remove ${d.label}`} onClick={() => onSave(value.filter((_, j) => j !== i))}>
                <Icon name="x" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="field-row">
        <input
          className="input"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Anniversary"
          aria-label="What the date is"
          style={{ flex: '1 1 140px' }}
        />
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" style={{ width: 'auto' }} />
        <button
          type="button"
          className="btn sm"
          disabled={!label.trim() || !date}
          onClick={() => {
            onSave([...value, { label: label.trim(), date }]);
            setLabel('');
            setDate('');
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

export function PersonPage() {
  const { id } = useParams();
  const { data } = useApi<PersonDetail>(`/api/people/${id}`);
  const { data: settings } = useSettings();
  const act = useAct();
  const remove = useRemove();
  const ui = useUI();
  const nav = useNavigate();
  const caughtUp = useCaughtUp();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  useEffect(() => {
    setFirst(data?.person.firstName ?? '');
    setLast(data?.person.lastName ?? '');
  }, [data?.person.firstName, data?.person.lastName]);
  if (!data) return null;
  const p = data.person;
  const save = (body: Record<string, unknown>) => act({ path: `/api/people/${p.id}`, method: 'PATCH', body }).catch((err) => ui.toast((err as Error).message));
  // The area's details, plus any detail that already has something in it.
  const on = new Set(fieldsForArea(p.area, settings?.peopleFields));
  const shown = PERSON_FIELDS.filter((f) => on.has(f.key) || fieldValue(p, f.key));
  const saveNames = () => {
    const f = first.trim();
    if (!f) {
      setFirst(p.firstName);
      return ui.toast('Everyone needs a first name.');
    }
    if (f !== p.firstName || (last.trim() || null) !== (p.lastName ?? null)) save({ firstName: f, lastName: last.trim() || null });
  };

  return (
    <div className="page narrow">
      <div className="head-group">
        <PageHeader back={{ to: '/people', label: 'People' }} title={p.name} />
        <div className="person-names">
          <label className="field">
            <span className="label">First name</span>
            <input
              className="input"
              value={first}
              onChange={(e) => setFirst(e.target.value)}
              onBlur={saveNames}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>
          <label className="field">
            <span className="label">Last name</span>
            <input
              className="input"
              value={last}
              placeholder="Optional"
              onChange={(e) => setLast(e.target.value)}
              onBlur={saveNames}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>
        </div>
        <div className="field">
          <span className="label">Area</span>
          <PickArea value={p.area} onPick={(area) => area !== p.area && save({ area })} />
        </div>
        <div className="field-row">
          <button className="btn sm" onClick={() => nav(`/calendar?new=1&person=${p.id}`)}>
            <Icon name="calendar" size={14} /> New event with {p.firstName || p.name.split(' ')[0]}
          </button>
        </div>
        <div className="person-fields">
          {shown.map((f) =>
            f.key === 'dates' ? (
              <DatesField key="dates" value={p.fields?.dates ?? []} onSave={(dates) => save({ fields: { dates } })} />
            ) : (
              <TextField
                key={f.key}
                label={f.label}
                type={f.type}
                placeholder={f.placeholder}
                value={fieldValue(p, f.key)}
                onSave={(v) => save(fieldPatch(f.key, v))}
              />
            ),
          )}
          <div className="field wide">
            <span className="label">Birthday</span>
            <BirthdayInput value={p.birthday} onChange={(birthday) => save({ birthday })} />
          </div>
          <div className="field wide">
            <span className="label">Keep in touch</span>
            <div className="field-row">
              <select
                className="input"
                style={{ width: 'auto' }}
                value={p.keepInTouchWeeks ?? ''}
                onChange={(e) =>
                  save({
                    keepInTouchWeeks: e.target.value ? Number(e.target.value) : null,
                  })
                }
                aria-label="How often to catch up"
              >
                {KEEP_CHOICES.map((c) => (
                  <option key={c.label} value={c.weeks ?? ''}>
                    {c.label}
                  </option>
                ))}
              </select>
              {p.keepInTouchWeeks && (
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => {
                    void caughtUp(p.id);
                    ui.toast(`Nice. Glad you caught up with ${p.firstName || p.name}.`);
                  }}
                >
                  We caught up
                </button>
              )}
            </div>
            {p.keepInTouchWeeks ? (
              <span className="small muted">
                {p.lastCaughtUp ? `Last caught up ${friendlyDate(p.lastCaughtUp)}. ` : ''}A gentle nudge shows on People when it’s been a while.
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <NoteEditor key={p.id} value={p.body} onSave={(body) => save({ body })} foldKey={`person:${p.id}`} placeholder="Notes" minHeight={120} />

      {data.events.length > 0 && (
        <section className="section">
          <h2 className="h2">
            Events together <span className="count">{data.events.length}</span>
          </h2>
          <ul className="rows">
            {data.events.map((e) => (
              <li key={e.id}>
                <Link to={`/e/${e.id}`} className="row">
                  <Icon name="calendar" size={16} />
                  <span style={{ flex: 1 }}>{e.title}</span>
                  <span className="small muted">{friendlyDate(e.date)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.meetings.length > 0 && (
        <section className="section">
          <h2 className="h2">
            Earlier meeting notes <span className="count">{data.meetings.length}</span>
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
