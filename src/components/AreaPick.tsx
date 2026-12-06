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

/** A compact row of area chips: color, icon, and name. One tap picks. */
export function AreaChips({ value, onPick, label = 'Area' }: { value?: string | null; onPick: (id: string) => void; label?: string }) {
  const areas = useAreas();
  return (
    <div className="area-chips" role="radiogroup" aria-label={label}>
      {areas.areas.map((a) => (
        <button
          key={a.id}
          type="button"
          role="radio"
          aria-checked={value === a.id}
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
