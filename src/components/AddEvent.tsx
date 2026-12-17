import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { AddTask } from './Items';

/* Adding an event belongs with the agenda: a link in its header, or a tap on a free stretch of time.
   Wide screens open the add row right in the agenda; phones open it as a sheet from the bottom, so the
   keyboard never covers it and the agenda doesn't jump around. */

export type EventDraft = { start: string; end: string } | 'blank';

export const hhmm = (min: number) => {
  const m = Math.max(0, Math.min(1439, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export const howLong = (m: number) => {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return [h ? `${h} hr` : '', r ? `${r} min` : ''].filter(Boolean).join(' ');
};

/** A free stretch from `a` to `b` (minutes) becomes a draft: it starts at the gap and runs up to an hour, never past it. */
export const draftFor = (a: number, b: number): EventDraft => ({ start: hhmm(a), end: hhmm(Math.min(b, a + 60)) });

export function AddEventLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ag-add-link" onClick={onClick}>
      <Icon name="plus" size={14} /> Add event
    </button>
  );
}

/** The add row, inline or as a sheet. It closes a moment after an event is added, once "Event added" has shown. */
export function AddEventPanel({ date, draft, sheet, onClose }: { date: string; draft: EventDraft; sheet?: boolean; onClose: () => void }) {
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!sheet) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet, onClose]);

  const row = (
    <AddTask
      key={draft === 'blank' ? 'blank' : `${draft.start}-${draft.end}`}
      defaults={{}}
      placeholder="What’s happening?"
      requireArea
      events={{ date }}
      eventOnly
      confirm
      autoFocus
      times={draft === 'blank' ? undefined : draft}
      onAdded={() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(onClose, 1200);
      }}
    />
  );

  if (!sheet)
    return (
      <div className="ag-add">
        {row}
        <button type="button" className="ag-add-cancel small" onClick={onClose}>
          Cancel
        </button>
      </div>
    );
  // On the page itself, so a tile's own layer can't trap it under the tab bar.
  return createPortal(
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <div className="ev-sheet" role="dialog" aria-modal="true" aria-labelledby="ev-sheet-title">
        <div className="ev-sheet-head">
          <h2 id="ev-sheet-title" className="sheet-title">
            <Icon name="calendar" size={17} /> New event
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={18} />
          </button>
        </div>
        {row}
      </div>
    </>,
    document.body,
  );
}
