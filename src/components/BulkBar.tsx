import { useEffect } from 'react';
import { type Item, addDays, patchItem, today, useAct, useRemoveMany } from '../api';
import { useAreas } from '../areas';
import { selection, useSelection } from '../lib/selection';
import { statusOf } from '../lib/taskOptions';
import { useTaskOptions } from '../settings';
import { useUI } from '../ui';
import { type MenuEntry, openMenu } from './ContextMenu';
import { Icon } from './Icon';
import { nextMonday } from './Items';

/* The bar that appears when several tasks are picked: change their date, area, or status together, check them
   off, or delete them. Every change comes with one Undo for the lot. */

export function BulkBar() {
  const picked = useSelection();
  const act = useAct();
  const ui = useUI();
  const removeMany = useRemoveMany();
  const areas = useAreas();
  const opts = useTaskOptions();
  const items = [...picked.values()];
  const n = items.length;

  // Escape lets go of the picks, wherever focus is.
  useEffect(() => {
    if (!n) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && selection.clear();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [n]);

  if (!n) return null;
  const tasks = (n: number) => `${n} task${n === 1 ? '' : 's'}`;

  /** Saves the same change on every picked task, with one Undo that puts each back as it was. */
  const apply = async (change: Partial<Item>, said: string, before: (i: Item) => Partial<Item>) => {
    const was = items.map((i) => [i, before(i)] as const);
    selection.clear();
    try {
      await Promise.all(items.map((i) => act(patchItem(i, change))));
      ui.toast(`${said} · ${tasks(items.length)}`, {
        label: 'Undo',
        run: () => void Promise.all(was.map(([i, b]) => act(patchItem(i, b)))),
      });
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  const due = (d: string | null, said: string) => apply({ dueDate: d }, said, (i) => ({ dueDate: i.dueDate }));

  const dueMenu = (): MenuEntry[] => [
    { label: 'Today', icon: 'today', hint: 'T', run: () => void due(today(), 'Due today') },
    { label: 'Tomorrow', icon: 'sun', hint: 'M', run: () => void due(addDays(today(), 1), 'Moved to tomorrow') },
    { label: 'Next week', icon: 'arrowRight', hint: 'W', run: () => void due(nextMonday(), 'Moved to next week') },
    'sep',
    { label: 'No date', icon: 'calendarOff', run: () => void due(null, 'Dates cleared') },
  ];
  const areaMenu = (): MenuEntry[] =>
    areas.areas.map((a) => ({
      label: a.name,
      dot: areas.color(a.id),
      run: () => void apply({ area: a.id }, `Moved to ${a.name}`, (i) => ({ area: i.area })),
    }));
  const statusMenu = (): MenuEntry[] =>
    opts.statusList.map((x) => ({
      label: x.label,
      dot: x.color,
      run: () => void apply({ stage: x.id }, `Set to ${x.label}`, (i) => ({ stage: statusOf(i, opts.statusList)?.id ?? null, status: i.status })),
    }));

  return (
    <div className="bulk-bar" role="toolbar" aria-label={`${tasks(n)} picked`}>
      <span className="bulk-count">{tasks(n)}</span>
      <button type="button" className="bulk-btn" onClick={(e) => openMenu(e, dueMenu(), 'Due date')}>
        <Icon name="calendar" size={15} /> Due
      </button>
      <button type="button" className="bulk-btn" onClick={(e) => openMenu(e, areaMenu(), 'Area')}>
        <Icon name="folder" size={15} /> Area
      </button>
      {opts.statuses && (
        <button type="button" className="bulk-btn" onClick={(e) => openMenu(e, statusMenu(), 'Status')}>
          <Icon name="tag" size={15} /> Status
        </button>
      )}
      <button type="button" className="bulk-btn" onClick={() => void apply({ status: 'done' }, 'Done', (i) => ({ status: i.status }))}>
        <Icon name="check" size={15} /> Done
      </button>
      <button
        type="button"
        className="bulk-btn danger"
        onClick={() => {
          const list = items;
          selection.clear();
          removeMany(
            list.map((i) => ({ path: `/api/tasks/${i.id}`, id: i.id })),
            `Deleted ${tasks(list.length)}`,
          );
        }}
      >
        <Icon name="trash" size={15} /> Delete
      </button>
      <button type="button" className="icon-btn bulk-x" aria-label="Let go of these" onClick={() => selection.clear()}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
