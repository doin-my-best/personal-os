import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAreas } from '../areas';
import { Icon } from './Icon';

/**
 * An area's icon and name in its color, for task and note rows. Tapping it shows everything in that
 * area: tasks by default, or notes with `on="notes"`. It sits inside rows that are links or buttons
 * themselves, so it acts as a link without being a nested <a>.
 */
export function AreaTag({
  id,
  iconOnly = false,
  on = 'tasks',
  static: still = false,
  quiet = false,
}: {
  id: string;
  iconOnly?: boolean;
  on?: 'tasks' | 'notes';
  static?: boolean;
  /** Inside a row that's already a button: still clickable, but not a second control for keyboards and screen readers. */
  quiet?: boolean;
}) {
  const areas = useAreas();
  const nav = useNavigate();
  const a = areas.get(id);
  if (!a) return null;
  const to = on === 'notes' ? `/notes?area=${encodeURIComponent(id)}` : `/tasks/${encodeURIComponent(id)}`;
  const go = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    nav(to);
  };
  const style = { '--area': a.color } as CSSProperties;
  if (still)
    return (
      <span className="area-tag" style={style} title={a.name}>
        <Icon name={areas.icon(id)} size={12} stroke={2} />
        {!iconOnly && a.name}
      </span>
    );
  return (
    <span
      className="area-tag linked"
      style={style}
      title={`Show ${a.name}`}
      role={quiet ? undefined : 'link'}
      tabIndex={quiet ? undefined : 0}
      onClick={go}
      onKeyDown={quiet ? undefined : (e) => (e.key === 'Enter' || e.key === ' ') && go(e)}
    >
      <Icon name={areas.icon(id)} size={12} stroke={2} />
      {!iconOnly && a.name}
    </span>
  );
}
