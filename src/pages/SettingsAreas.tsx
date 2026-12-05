import { type CSSProperties, useState } from 'react';
import { AREA_CAP, type AreaInfo, useAct } from '../api';
import { AREA_COLORS, useAreas } from '../areas';
import { Icon } from '../components/Icon';
import { IconPicker } from '../components/IconPicker';
import { useUI } from '../ui';

/** Settings → Areas: each area is a task list and a note type. Add, rename, recolor, reorder, number, or remove. */
export function AreasSection() {
  const { areas } = useAreas();
  const act = useAct();
  const ui = useUI();
  const [name, setName] = useState('');
  const full = areas.length >= AREA_CAP;

  const run = async (v: Parameters<typeof act>[0]) => {
    try {
      return await act(v);
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  const patch = (id: string, body: Partial<AreaInfo>) => run({ path: `/api/areas/${id}`, method: 'PATCH', body });
  const move = (i: number, by: number) => {
    const ids = areas.map((a) => a.id);
    const [m] = ids.splice(i, 1);
    ids.splice(i + by, 0, m);
    void run({ path: '/api/areas/order', method: 'PUT', body: { ids } });
  };
  const add = async () => {
    const n = name.trim();
    if (!n || full) return;
    const used = new Set(areas.map((a) => a.color.toUpperCase()));
    const color = AREA_COLORS.find((c) => !used.has(c)) ?? AREA_COLORS[AREA_COLORS.length - 1];
    if (await run({ path: '/api/areas', body: { name: n, color } })) setName('');
  };

  return (
    <>
      <section className="section">
        <p className="small muted">Each area is a task list and a kind of note. Tag a quick capture with #name to file it.</p>
        <ul className="rows area-settings">
          {areas.map((a, i) => (
            <AreaRow key={a.id} a={a} first={i === 0} last={i === areas.length - 1} others={areas.filter((x) => x.id !== a.id)} onPatch={(b) => patch(a.id, b)} onMove={(by) => move(i, by)} onRemove={(to) => run({ path: `/api/areas/${a.id}${to ? `?moveTo=${encodeURIComponent(to)}` : ''}`, method: 'DELETE' }).then((r) => r && ui.toast(`${a.name} removed`))} />
          ))}
        </ul>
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
  first,
  last,
  others,
  onPatch,
  onMove,
  onRemove,
}: {
  a: AreaInfo;
  first: boolean;
  last: boolean;
  others: AreaInfo[];
  onPatch: (b: Partial<AreaInfo>) => unknown;
  onMove: (by: number) => void;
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
    <li className="row area-setting" style={{ '--area': a.color } as CSSProperties}>
      <div className="area-setting-top">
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
        <button type="button" className="icon-btn" aria-label={`Move ${a.name} up`} style={{ visibility: first ? 'hidden' : undefined }} onClick={() => onMove(-1)}>
          <Icon name="chevron" size={16} className="up" />
        </button>
        <button type="button" className="icon-btn" aria-label={`Move ${a.name} down`} style={{ visibility: last ? 'hidden' : undefined }} onClick={() => onMove(1)}>
          <Icon name="chevron" size={16} className="rot" />
        </button>
      </div>
      <div className="area-setting-bottom">
        <div className="swatches small" role="radiogroup" aria-label={`Color for ${a.name}`}>
          {AREA_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={a.color.toUpperCase() === c} aria-label={c} className={`swatch${a.color.toUpperCase() === c ? ' on' : ''}`} style={{ background: c }} onClick={() => onPatch({ color: c })} />
          ))}
        </div>
        <label className="area-numbered">
          <button type="button" role="switch" aria-checked={a.numbered} aria-label={`A-numbers for ${a.name}`} className={`switch${a.numbered ? ' on' : ''}`} onClick={() => onPatch({ numbered: !a.numbered })}>
            <span />
          </button>
          <span className="small">A-numbers</span>
        </label>
        <span className="small faint area-counts">
          {a.open} open · {a.notes} note{a.notes === 1 ? '' : 's'}
        </span>
        {!removing && (
          <button type="button" className="btn ghost sm danger" onClick={() => setRemoving(true)}>
            <Icon name="trash" size={14} /> Remove
          </button>
        )}
      </div>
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
    </li>
  );
}
