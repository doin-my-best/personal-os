import { useState } from 'react';
import { type Item, addDays, friendlyDate, newId, parseDate, patchItem, today, useAct, useRemove } from '../api';
import { useAreas } from '../areas';
import { useSettings, useTaskOptions } from '../settings';
import { statusOf } from '../lib/taskOptions';
import { useUI } from '../ui';
import type { MenuEntry } from './ContextMenu';
import { MonthCalendar, monthOf } from './MonthCalendar';

/* What a right-click on a task offers: its date, star, priority, area, done, details, and delete. */

const weekday = (d: string) => parseDate(d).toLocaleDateString(undefined, { weekday: 'short' });

/** Next Monday (a week from today if today is Monday). */
const nextWeek = () => {
  const t = today();
  const dow = parseDate(t).getDay();
  return addDays(t, ((8 - dow) % 7) || 7);
};

function DatePanel({ value, onPick }: { value: string | null; onPick: (d: string) => void }) {
  const [ym, setYm] = useState(monthOf(value ?? today()));
  return (
    <div className="cm-cal">
      <MonthCalendar ym={ym} setYm={setYm} selected={value} onSelect={(d) => d && onPick(d)} marks={{}} legend={false} sticky />
    </div>
  );
}

export function useTaskMenu() {
  const act = useAct();
  const remove = useRemove();
  const ui = useUI();
  const areas = useAreas();
  const { data: settings } = useSettings();
  const taskOpts = useTaskOptions();

  return (item: Item, opts: { toggle: () => void; isPick: boolean }): MenuEntry[] => {
    const done = item.status === 'done';
    const t = today();
    const tmw = addDays(t, 1);
    const nw = nextWeek();
    // The coming Saturday (today, if it's Saturday).
    const sat = addDays(t, (6 - parseDate(t).getDay() + 7) % 7);
    const fail = (e: unknown) => ui.toast((e as Error).message);

    const due = (d: string | null) => {
      if (d === item.dueDate) return;
      const was = item.dueDate;
      act(patchItem(item, { dueDate: d }))
        .then(() => ui.toast(d ? `Due ${friendlyDate(d).toLowerCase()}` : 'Date cleared', { label: 'Undo', run: () => void act(patchItem(item, { dueDate: was })) }))
        .catch(fail);
    };

    // Stars are today's Daybreak picks, so they're offered once today's Daybreak is done or skipped.
    const db = settings?.daybreak?.date === t ? settings.daybreak : null;
    const star = () => {
      if (!db) return;
      const picks = opts.isPick ? db.picks.filter((id) => id !== item.id) : [...db.picks, item.id];
      if (!opts.isPick && db.picks.length >= 3) return ui.toast('You already have three picks for today. Unstar one first.');
      act({ path: '/api/settings', method: 'PATCH', body: { daybreak: { ...db, picks } } }).catch(fail);
    };

    const step = !!item.parentId;
    return [
      {
        label: 'Due',
        icon: 'calendar',
        hint: item.dueDate ? friendlyDate(item.dueDate) : 'No date',
        sub: [
          { label: 'Today', icon: 'today', hint: weekday(t), keys: 'T', checked: item.dueDate === t, run: () => due(t) },
          { label: 'Tomorrow', icon: 'sun', hint: weekday(tmw), keys: 'M', checked: item.dueDate === tmw, run: () => due(tmw) },
          ...(sat !== tmw ? [{ label: 'This weekend', icon: 'calendar' as const, hint: friendlyDate(sat), checked: item.dueDate === sat, run: () => due(sat) }] : []),
          { label: 'Next week', icon: 'arrowRight', hint: friendlyDate(nw), keys: 'W', checked: item.dueDate === nw, run: () => due(nw) },
          { label: 'Pick a date', icon: 'calendar', panel: (close) => <DatePanel value={item.dueDate} onPick={(d) => (close(), due(d))} /> },
          ...(item.dueDate ? (['sep', { label: 'No date', icon: 'calendarOff', run: () => due(null) }] as MenuEntry[]) : []),
        ],
      },
      ...(db && !done ? [{ label: opts.isPick ? 'Unstar for today' : 'Star for today', icon: 'star' as const, run: star }] : []),
      ...(taskOpts.statuses
        ? [
            {
              label: 'Status',
              icon: 'tag' as const,
              hint: statusOf(item, taskOpts.statusList)?.label,
              sub: taskOpts.statusList.map((x) => ({
                label: x.label,
                dot: x.color,
                checked: statusOf(item, taskOpts.statusList)?.id === x.id,
                run: () => void act(patchItem(item, { stage: x.id })).catch(fail),
              })),
            },
          ]
        : []),
      ...(taskOpts.priority || item.flagged
        ? [{ label: 'Priority', icon: 'flag' as const, checked: !!item.flagged, run: () => void act(patchItem(item, { flagged: !item.flagged })).catch(fail) }]
        : []),
      step
        ? { label: 'Area', icon: 'folder', hint: 'From its task', disabled: true }
        : {
            label: 'Move to area',
            icon: 'folder',
            hint: item.area ? areas.areas.find((a) => a.id === item.area)?.name : undefined,
            sub: areas.areas.map((a) => ({
              label: a.name,
              dot: areas.color(a.id),
              checked: item.area === a.id,
              run: () => {
                if (item.area === a.id) return;
                const was = item.area;
                act(patchItem(item, { area: a.id }))
                  .then(() => ui.toast(`Moved to ${a.name}`, { label: 'Undo', run: () => void act(patchItem(item, { area: was })) }))
                  .catch(fail);
              },
            })),
          },
      'sep',
      { label: done ? 'Reopen' : 'Mark done', icon: 'check', keys: 'X', run: opts.toggle },
      { label: 'Open details', icon: 'expand', keys: '↵', run: () => ui.openItem(item) },
      ...(taskOpts.subtasks && !step
        ? [
            {
              label: 'Add sub-task',
              icon: 'plus' as const,
              run: () => {
                ui.openItem(item);
                // Once the sheet is open, straight to its "Add a sub-task" box.
                window.setTimeout(() => document.querySelector<HTMLInputElement>('.drawer input[placeholder="Add a sub-task"]')?.focus(), 350);
              },
            },
          ]
        : []),
      {
        label: 'Duplicate',
        icon: 'tilesPlus',
        run: () =>
          void act({
            path: '/api/tasks',
            method: 'POST',
            body: {
              id: newId(),
              title: item.title,
              area: item.area,
              dueDate: item.dueDate,
              dueTime: item.dueTime,
              startDate: item.startDate,
              flagged: item.flagged,
              recurrence: item.recurrence,
              body: item.body,
              parentId: item.parentId,
            },
          })
            .then(() => ui.toast('Duplicated'))
            .catch(fail),
      },
      'sep',
      { label: 'Delete', icon: 'trash', danger: true, keys: 'Del', run: () => void remove(`/api/tasks/${item.id}`, item.id, 'Task deleted').catch(fail) },
    ];
  };
}
