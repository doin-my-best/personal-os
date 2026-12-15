import { useState } from 'react';
import { useAct } from '../api';
import { useAreas } from '../areas';
import { useUI } from '../ui';
import { hhmm } from './AddEvent';
import type { MenuEntry } from './ContextMenu';
import type { Slot } from './Schedule';
import { TimeInput } from './TimeInput';

/* What a right-click on an event offers. Your own events can change time, area, or go; events from a
   connected calendar are read-only here, so they just open. */

function TimePanel({ start, end, onSave }: { start: string; end: string; onSave: (s: string, e: string) => void }) {
  const [s, setS] = useState(start);
  const [e, setE] = useState(end);
  return (
    <form
      className="cm-time"
      onSubmit={(ev) => {
        ev.preventDefault();
        onSave(s, e);
      }}
    >
      <div className="cm-time-row">
        <TimeInput className="add-time" value={s} onChange={setS} aria-label="Starts" />
        <span className="small muted">to</span>
        <TimeInput className="add-time" value={e} from={s} onChange={setE} aria-label="Ends" />
      </div>
      <button type="submit" className="btn sm primary">
        Save
      </button>
    </form>
  );
}

export function useEventMenu() {
  const act = useAct();
  const ui = useUI();
  const areas = useAreas();

  return (s: Slot, open: () => void): MenuEntry[] => {
    const e = s.event;
    const own = e?.source === 'own' && e.eventId;
    const fail = (err: unknown) => ui.toast((err as Error).message);
    const openEntry: MenuEntry = { label: own ? 'Open event' : s.noteId ? 'Open meeting note' : 'Start meeting note', icon: own ? 'calendar' : 'notes', run: open };
    if (!own) return [openEntry];
    const path = `/api/events/${e.eventId}`;
    const timed = s.start !== null && s.end !== null;
    return [
      openEntry,
      ...(timed
        ? [
            {
              label: 'Change time',
              icon: 'clock' as const,
              panel: (close: () => void) => (
                <TimePanel
                  start={hhmm(s.start!)}
                  end={hhmm(s.end!)}
                  onSave={(a, b) => {
                    close();
                    act({ path, method: 'PATCH', body: { startTime: a, endTime: b } })
                      .then(() => ui.toast('Time changed'))
                      .catch(fail);
                  }}
                />
              ),
            },
          ]
        : []),
      {
        label: 'Move to area',
        icon: 'folder',
        sub: areas.areas.map((a) => ({
          label: a.name,
          dot: areas.color(a.id),
          checked: e.area === a.id,
          run: () => void act({ path, method: 'PATCH', body: { area: a.id } }).catch(fail),
        })),
      },
      'sep',
      {
        label: 'Delete',
        icon: 'trash',
        danger: true,
        run: () => void act({ path, method: 'DELETE' }).then(() => ui.toast('Event deleted')).catch(fail),
      },
    ];
  };
}
