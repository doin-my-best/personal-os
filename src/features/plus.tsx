import { Icon } from '../components/Icon';

/** The phone tab bar's plus button. Opens the capture sheet for now. */
export function PlusButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button className="tab-add" aria-label="Add an action, note, meeting, or jot" onClick={onOpen}>
      <Icon name="plus" size={22} stroke={2} />
    </button>
  );
}
