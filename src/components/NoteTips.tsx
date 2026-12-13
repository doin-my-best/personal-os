import { useState } from 'react';
import { useAct } from '../api';
import { useSettings } from '../settings';
import { Icon } from './Icon';

/** A note counts as "going" once it has a few lines or a decent paragraph. */
const settled = (body: string) => body.split('\n').filter((l) => l.trim()).length >= 4 || body.trim().length >= 160;

/**
 * Sits just above a daily note while it's new: a nudge on what to write, and the three things that make notes
 * here different. It stays while you get going (so you can read it as you type), and goes once the note has
 * some real content or you tap "Got it," which puts it away for good.
 */
export function NoteTips({ body }: { body: string }) {
  const { data: settings } = useSettings();
  const act = useAct();
  // Only shows for a note that was empty when you arrived, so a full note never grows a tip box.
  const [fresh] = useState(() => !body.trim());
  if (!settings || settings.noteTipsDismissed || !fresh || settled(body)) return null;
  const dismiss = () => void act({ path: '/api/settings', method: 'PATCH', body: { noteTipsDismissed: true } }).catch(() => {});
  return (
    <div className="note-tips" role="note">
      <div className="note-tips-head">
        <p>Not sure what to write? What’s on your mind, a small win, or something to remember about today.</p>
        <button type="button" className="note-tips-ok" onClick={dismiss}>
          Got it
        </button>
      </div>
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
