import { toBody } from '../lib/toBody';
import { useEffect, useRef, useState } from 'react';
import { useDialogFocus } from './ItemDrawer';
import { Icon } from './Icon';

/* Press ? anywhere (on a keyboard) for every shortcut, on one card. */

const GROUPS: { h: string; keys: [string, string][] }[] = [
  {
    h: 'Anywhere',
    keys: [
      ['N', 'New: task, event, note, or person'],
      ['Ctrl K  ·  ⌘K', 'Search and jump'],
      ['Ctrl Z  ·  ⌘Z', 'Undo the last change'],
      ['?', 'This list'],
    ],
  },
  {
    h: 'On a task',
    keys: [
      ['↑ ↓  or  J K', 'Move between tasks'],
      ['Return', 'Open it'],
      ['X', 'Check it off (or reopen)'],
      ['T  ·  M  ·  W', 'Due today, tomorrow, or next week'],
      ['Delete', 'Delete it'],
      ['→  ·  ←', 'Show or hide its sub-tasks'],
      ['Alt ↑ ↓', 'Move it up or down (lists you can reorder)'],
      ['Menu key  ·  Shift F10', 'Its menu, same as a right-click'],
    ],
  },
  {
    h: 'Picking several',
    keys: [
      ['Ctrl or ⌘ click', 'Pick one more'],
      ['Shift click', 'Pick everything in between'],
      ['Shift ↑ ↓', 'Pick as you move'],
      ['Escape', 'Let go of them'],
    ],
  },
  {
    h: 'Catch up',
    keys: [
      ['←  ·  →', 'Done, or today'],
      ['↑ (again for further)  then Return', 'Later'],
      ['↓', 'Nevermind'],
    ],
  },
];

export function Shortcuts() {
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (/input|textarea|select/i.test(el.tagName) || el.isContentEditable) return;
      if (e.key === '?' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!open) return null;
  return <Card card={card} onClose={() => setOpen(false)} />;
}

function Card({ card, onClose }: { card: React.RefObject<HTMLDivElement | null>; onClose: () => void }) {
  useDialogFocus(card);
  return toBody(
    <div className="overlay sc-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shortcuts" ref={card} role="dialog" aria-modal="true" aria-labelledby="sc-h" tabIndex={-1}>
        <div className="shortcuts-head">
          <h2 id="sc-h" className="h2">
            Keyboard shortcuts
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="shortcuts-grid">
          {GROUPS.map((g) => (
            <section key={g.h}>
              <h3 className="eyebrow">{g.h}</h3>
              <dl>
                {g.keys.map(([k, what]) => (
                  <div key={k} className="sc-row">
                    <dt>
                      <kbd>{k}</kbd>
                    </dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
