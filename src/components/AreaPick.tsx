import type { KeyboardEvent } from 'react';
import type { AreaInfo } from '../api';
import { useAreas } from '../areas';
import { Icon } from './Icon';

const squash = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

/**
 * Finds a `#area` tag in a title, matched by an area's id or name (spaces and dashes optional),
 * the same way quick capture does. Returns the area and the title without the tag.
 */
export function matchAreaTag(raw: string, areas: AreaInfo[]): { title: string; area: string | null } {
  let area: string | null = null;
  const title = raw
    .replace(/(^|\s)#([a-z0-9][a-z0-9_-]*)(?=\s|$)/gi, (m, sp: string, tag: string) => {
      if (area) return m;
      const hit = areas.find((a) => squash(a.id) === squash(tag) || squash(a.name) === squash(tag));
      if (!hit) return m;
      area = hit.id;
      return sp;
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { title, area };
}

/**
 * A compact row of area chips: color, icon, and name. One tap picks. With `none`, a "No area" chip leads the row
 * and picks null. It acts as one radio group: Tab lands on the chosen chip, and the arrow keys move along the row.
 */
export function AreaChips({
  value,
  onPick,
  label = 'Area',
  none,
}: {
  value?: string | null;
  onPick: (id: string) => void;
  label?: string;
  /** Shows "No area" first; picking it calls onNone. */
  none?: { onNone: () => void };
}) {
  const areas = useAreas();
  const ids: (string | null)[] = [...(none ? [null] : []), ...areas.areas.map((a) => a.id)];
  const current = ids.includes(value ?? null) ? (value ?? null) : ids[0];
  const pick = (id: string | null) => (id === null ? none?.onNone() : onPick(id));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = ids.indexOf(current);
    const next = ids[(at + step + ids.length) % ids.length];
    pick(next);
    requestAnimationFrame(() => (e.currentTarget.querySelector<HTMLElement>(`[data-id="${next ?? ''}"]`) ?? null)?.focus());
  };
  return (
    <div className="area-chips" role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {none && (
        <button
          type="button"
          role="radio"
          data-id=""
          aria-checked={value == null}
          tabIndex={current === null ? 0 : -1}
          className={`area-chip none${value == null ? ' on' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => none.onNone()}
        >
          No area
        </button>
      )}
      {areas.areas.map((a) => (
        <button
          key={a.id}
          type="button"
          role="radio"
          data-id={a.id}
          aria-checked={value === a.id}
          tabIndex={current === a.id ? 0 : -1}
          className={`area-chip${value === a.id ? ' on' : ''}`}
          style={{ ['--area' as string]: a.color }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(a.id)}
        >
          <Icon name={areas.icon(a.id)} size={14} />
          {a.name}
        </button>
      ))}
    </div>
  );
}
