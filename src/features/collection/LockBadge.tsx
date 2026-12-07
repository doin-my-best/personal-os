import { Icon } from '../../components/Icon';

/** Stub: a small lock and what it takes to unlock. */
export function LockBadge({ hint }: { hint: string }) {
  return (
    <span className="lock-badge">
      <Icon name="lock" size={12} /> {hint}
    </span>
  );
}
