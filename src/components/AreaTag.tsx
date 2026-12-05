import type { CSSProperties } from 'react';
import { useAreas } from '../areas';
import { Icon } from './Icon';

/** An area's icon and name in its color, for task and note rows. */
export function AreaTag({ id, iconOnly = false }: { id: string; iconOnly?: boolean }) {
  const areas = useAreas();
  const a = areas.get(id);
  if (!a) return null;
  return (
    <span className="area-tag" style={{ '--area': a.color } as CSSProperties} title={a.name}>
      <Icon name={areas.icon(id)} size={12} stroke={2} />
      {!iconOnly && a.name}
    </span>
  );
}
