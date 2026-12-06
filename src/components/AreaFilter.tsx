import type { CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAreas } from '../areas';
import { Icon } from './Icon';

/** The area filter in the URL (?area=<id|none>); empty string means all. */
export function useAreaParam(): [string, (v: string) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get('area') ?? '';
  const set = (v: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (v) next.set('area', v);
        else next.delete('area');
        return next;
      },
      { replace: true },
    );
  return [value, set];
}

/** A row of area chips: All, each area in its color, and No area. */
export function AreaChips({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const areas = useAreas();
  return (
    <div className="chip-row scroll area-chips" role="group" aria-label="Filter by area">
      <button className={`pill${value === '' ? ' on' : ''}`} aria-pressed={value === ''} onClick={() => onChange('')}>
        All
      </button>
      {areas.areas.map((a) => (
        <button
          key={a.id}
          className={`pill area-pill${value === a.id ? ' on' : ''}`}
          aria-pressed={value === a.id}
          style={{ '--area': a.color } as CSSProperties}
          onClick={() => onChange(value === a.id ? '' : a.id)}
        >
          <Icon name={areas.icon(a.id)} size={14} /> {a.name}
        </button>
      ))}
      <button className={`pill${value === 'none' ? ' on' : ''}`} aria-pressed={value === 'none'} onClick={() => onChange(value === 'none' ? '' : 'none')}>
        No area
      </button>
    </div>
  );
}
