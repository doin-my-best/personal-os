import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { AREA_CAP, type AreaInfo, api, queryClient, useAct } from '../api';
import { AREA_COLORS, useAreas } from '../areas';
import { Icon } from '../components/Icon';
import { IconPicker } from '../components/IconPicker';
import { SortableList } from '../components/SortableList';
import { useDismiss, useUI } from '../ui';
import { PERSON_FIELDS, type PersonFieldKey, fieldsForArea, useSettings } from '../settings';
import './settings-areas.css';

/** Settings → Areas: areas are colored labels for tasks and notes. Add, rename, recolor, reorder, or remove. */
export function AreasSection() {
  const { areas } = useAreas();
  const act = useAct();
  const ui = useUI();
  const [name, setName] = useState('');
  const full = areas.length >= AREA_CAP;
  // Visiting counts for Getting started's "Get to know your areas."
  useEffect(() => {
    void api('/api/getting-started/seen/areas', { method: 'POST' })
      .then(() => queryClient.invalidateQueries({ queryKey: ['getting-started'] }))
      .catch(() => {});
  }, []);

  const run = async (v: Parameters<typeof act>[0]) => {
    try {
      return await act(v);
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  const patch = (id: string, body: Partial<AreaInfo>) => run({ path: `/api/areas/${id}`, method: 'PATCH', body });
  const reorder = (next: AreaInfo[]) => void run({ path: '/api/areas/order', method: 'PUT', body: { ids: next.map((a) => a.id) } });
  const add = async () => {
    const n = name.trim();
    if (!n || full) return;
    const used = new Set(areas.map((a) => a.color.toUpperCase()));
    const color = AREA_COLORS.find((c) => !used.has(c)) ?? AREA_COLORS[AREA_COLORS.length - 1];
    // It shows in the list at once; if the server says no (a name that's taken), it's put back and the name stays.
    setName('');
    if (!(await run({ path: '/api/areas', body: { name: n, color } }))) setName(n);
  };

  return (
    <>
      <section className="section">
        <div className="areas-explain">
          <p>
            <b>Areas are the parts of your life</b>, like Work, Home, and Family. Each one has its own color, and every task, note, and person
            can belong to one.
          </p>
          <ul>
            <li>On Tasks, each area gets its own card.</li>
            <li>On Notes, areas are filters.</li>
            <li>When you add something quickly, type #home (or any area’s name) to put it there.</li>
          </ul>
          <p className="small muted">Rename, recolor, reorder, add, or remove them right here. You can have up to {AREA_CAP}.</p>
        </div>
        <SortableList
          items={areas}
          keyOf={(a) => a.id}
          labelOf={(a) => a.name}
          onReorder={reorder}
          className="rows area-settings"
          itemClassName="row area-setting"
          itemStyle={(a) => ({ '--area': a.color }) as CSSProperties}
          render={(a, grip) => (
            <AreaRow
              a={a}
              grip={grip}
              others={areas.filter((x) => x.id !== a.id)}
              onPatch={(b) => patch(a.id, b)}
              onRemove={(to) => run({ path: `/api/areas/${a.id}${to ? `?moveTo=${encodeURIComponent(to)}` : ''}`, method: 'DELETE' }).then((r) => r && ui.toast(`${a.name} removed`))}
            />
          )}
        />
      </section>
      <section className="section">
        <h2 className="h2">Add an area</h2>
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input className="input" style={{ flex: '1 1 200px' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like Side projects" aria-label="New area name" maxLength={40} disabled={full} />
          <button className="btn primary" disabled={full || !name.trim()}>
            <Icon name="plus" size={16} /> Add
          </button>
        </form>
        <p className="small faint">{full ? `You have ${AREA_CAP} areas, the most for now. Remove one to add another.` : `${areas.length} of ${AREA_CAP} areas`}</p>
      </section>
    </>
  );
}

function AreaRow({
  a,
  grip,
  others,
  onPatch,
  onRemove,
}: {
  a: AreaInfo;
  grip: ReactNode;
  others: AreaInfo[];
  onPatch: (b: Partial<AreaInfo>) => unknown;
  onRemove: (moveTo: string | null) => unknown;
}) {
  const { icon } = useAreas();
  const [removing, setRemoving] = useState(false);
  const [moveTo, setMoveTo] = useState<string>(others[0]?.id ?? '');
  const rename = (v: string) => {
    const n = v.trim();
    if (n && n !== a.name) void onPatch({ name: n });
  };
  const hasStuff = a.open + a.notes > 0;
  return (
    <>
      <div className="area-setting-top">
        {grip}
        <span className="area-setting-icon">
          <IconPicker value={icon(a.id)} label={a.name} onPick={(n) => onPatch({ icon: n })} />
        </span>
        <input
          key={a.name}
          className="input area-name-input"
          defaultValue={a.name}
          aria-label={`Name of ${a.name}`}
          maxLength={40}
          onBlur={(e) => rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = a.name;
              e.currentTarget.blur();
            }
          }}
        />
        <ColorPicker value={a.color} label={a.name} onPick={(color) => onPatch({ color })} />
        <button type="button" className="icon-btn area-remove-btn" aria-label={`Remove ${a.name}`} title={`Remove ${a.name}`} aria-expanded={removing} onClick={() => setRemoving((r) => !r)}>
          <Icon name="trash" size={16} />
        </button>
      </div>
      <span className="small faint area-counts">
        {a.open} open · {a.notes} note{a.notes === 1 ? '' : 's'}
      </span>
      {removing && (
        <div className="area-remove">
          <span className="small">{hasStuff ? `Move ${a.name}’s tasks and notes to` : `Remove ${a.name}? It has no open tasks or notes. Anything finished in it moves to`}</span>
          <select className="select" style={{ width: 'auto' }} value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Move them to">
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
            <option value="">No area</option>
          </select>
          <button type="button" className="btn sm danger" onClick={() => void onRemove(moveTo || null)}>
            Remove {a.name}
          </button>
          <button type="button" className="btn ghost sm" onClick={() => setRemoving(false)}>
            Cancel
          </button>
        </div>
      )}
    </>
  );
}

/** The details most people reach for, shown first; the rest sit behind "more". */
const COMMON_DETAILS: PersonFieldKey[] = ['email', 'phone', 'title', 'organization', 'address', 'partner'];

/**
 * Settings → People: which details each area's people show, as one table. Details run down the side, areas
 * across the top, and a checkbox sits where they meet. Personal contacts rarely need a title or an organization;
 * work contacts might. Name, area, birthday, and notes are always there.
 */
export function PeopleSettingsSection() {
  const { areas } = useAreas();
  const { data: settings } = useSettings();
  const act = useAct();
  const ui = useUI();
  const [all, setAll] = useState(false);
  // Your latest choices show the moment you tap, and quick taps in a row each build on the one before.
  const [local, setLocal] = useState<Record<string, PersonFieldKey[]>>({});
  const latest = useRef(local);
  const saved = settings?.peopleFields ?? {};
  const current = (id: string): PersonFieldKey[] => latest.current[id] ?? local[id] ?? fieldsForArea(id, saved);
  const toggle = (areaId: string, key: PersonFieldKey) => {
    const on = new Set(current(areaId));
    if (on.has(key)) on.delete(key);
    else on.add(key);
    const list = PERSON_FIELDS.map((f) => f.key).filter((k) => on.has(k));
    latest.current = { ...latest.current, [areaId]: list };
    setLocal(latest.current);
    const next = { ...saved, ...latest.current };
    act({ path: '/api/settings', method: 'PATCH', body: { peopleFields: next } }).catch((e) => ui.toast((e as Error).message));
  };
  const rows = PERSON_FIELDS.filter((f) => all || COMMON_DETAILS.includes(f.key));
  const more = PERSON_FIELDS.length - COMMON_DETAILS.length;
  return (
    <section className="section">
      <h2 className="h2">Details by area</h2>
      <p className="muted small">Check what to keep for the people in each area. Name, birthday, and notes are always there.</p>
      <div className="people-table-wrap">
        <table className="people-table">
          <thead>
            <tr>
              <th scope="col" className="pt-detail">
                <span className="sr-only">Detail</span>
              </th>
              {areas.map((a) => (
                <th key={a.id} scope="col" title={a.name}>
                  <i className="dot" style={{ background: a.color }} aria-hidden />
                  <span className="pt-area">{a.name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.key}>
                <th scope="row" className="pt-detail">
                  {f.label}
                </th>
                {areas.map((a) => {
                  const on = current(a.id).includes(f.key);
                  return (
                    <td key={a.id}>
                      <input type="checkbox" className="pt-check" checked={on} onChange={() => toggle(a.id, f.key)} aria-label={`${f.label} for ${a.name}`} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="link-btn pt-more" aria-expanded={all} onClick={() => setAll((x) => !x)}>
        {all ? 'Fewer details' : `${more} more details`} <Icon name="chevron" size={12} className={all ? 'turn-up' : 'turn-down'} />
      </button>
    </section>
  );
}

/** One swatch showing the area's color; tapping it opens the palette. */
function ColorPicker({ value, label, onPick }: { value: string; label: string; onPick: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  const current = value.toUpperCase();
  return (
    <div className="color-picker" ref={ref}>
      <button
        type="button"
        className="color-current"
        style={{ background: value }}
        aria-label={`Change color for ${label}`}
        aria-expanded={open}
        title="Color"
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <div className="color-pop swatches" role="radiogroup" aria-label={`Colors for ${label}`}>
          {AREA_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={current === c}
              aria-label={c}
              className={`swatch${current === c ? ' on' : ''}`}
              style={{ background: c }}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
