import { Icon } from './Icon';

/**
 * Shown under an empty daily note: a nudge on what to write, and the three things that make notes here
 * different. It goes away as soon as there's something in the note.
 */
export function NoteTips() {
  return (
    <div className="note-tips">
      <p>Not sure what to write? What’s on your mind, a small win, or something to remember about today.</p>
      <ul>
        <li>
          <Icon name="indent" size={14} /> <span><b>Indent</b> a line to tuck it under the one above, with Tab or the indent button.</span>
        </li>
        <li>
          <Icon name="chevron" size={14} /> <span><b>Fold</b> what’s under a line by tapping the arrow beside it.</span>
        </li>
        <li>
          <span className="note-tips-at">@</span> <span><b>Mention</b> a person, task, or note, or make a new one, by typing @.</span>
        </li>
      </ul>
    </div>
  );
}
