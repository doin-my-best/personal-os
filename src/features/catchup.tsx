/**
 * Catch up: actions whose day has passed leave Today and wait here as a deck of cards.
 * Stubs for now. The catch-up agent fills these in.
 */
import { PageHeader } from '../components/PageHeader';

/** A soft line in the Today header saying how many things are waiting to be caught up on. */
export function CatchUpLine() {
  return null;
}

/** The catch-up card deck. */
export function CatchUpPage() {
  return (
    <div className="page narrow">
      <PageHeader back={{ to: '/', label: 'Today' }} title="Catch up" />
      <p className="empty">All caught up.</p>
    </div>
  );
}
