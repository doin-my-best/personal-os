import { Icon } from '../../components/Icon';
import './collection.css';

/** A small lock and how to earn it, for locked tiles in pickers. */
export function LockBadge({ hint }: { hint: string }) {
  return (
    <span className="lock-badge">
      <Icon name="lock" size={12} />
      <span>{hint}</span>
    </span>
  );
}
