import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { useFeatures } from '../features/registry';
import { STATUS_COLORS, STATUS_LABEL_MAX, STATUS_MAX, type TaskOptions, type TaskStatus, defaultDone, defaultOpen, taskOptions } from '../lib/taskOptions';
import type { Settings } from '../settings';
import { useUI } from '../ui';
import './settings-tasks.css';

/* Settings › Organize › Tasks: the parts of a task you use, your own statuses, and where new ones land. */

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <li className="row">
      <span className="person-main">
        <span className="row-title">{label}</span>
        <span className="small faint">{hint}</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
        <span />
      </button>
    </li>
  );
}

const slug = (label: string, taken: string[]) => {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'status';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
};

export function TasksSection({ data, set }: { data: Settings; set: (b: Partial<Settings>) => Promise<unknown> }) {
  const ui = useUI();
  const feats = useFeatures();
  const opts = taskOptions(data.taskOptions);
  const save = (patch: Partial<TaskOptions>) => set({ tasks: { ...opts, ...patch } }).catch((e) => ui.toast((e as Error).message));
  const startsOn = feats.on('startdates');

  return (
    <>
      <section className="section" id="task-parts">
        <h2 className="h2">What a task has</h2>
        <ul className="rows">
          <Toggle
            label="Start dates"
            hint="A Start box beside Due. Started tasks show on Today until they’re due."
            on={startsOn}
            onChange={(v) => void set({ features: { ...(data.features ?? {}), startdates: v } } as Partial<Settings>)}
          />
          <Toggle label="Sub-tasks" hint="Smaller tasks inside a task, each with its own date." on={opts.subtasks} onChange={(v) => void save({ subtasks: v })} />
          <Toggle label="Priority" hint="Mark the ones that matter most; they sit at the top of their list." on={opts.priority} onChange={(v) => void save({ priority: v })} />
          <Toggle label="Repeat" hint="Tasks that come back every day, week, or month." on={opts.repeat} onChange={(v) => void save({ repeat: v })} />
        </ul>
        <p className="small faint">Turning one off hides it everywhere. Anything you already set is kept, in case you turn it back on.</p>
      </section>

      <section className="section" id="new-tasks">
        <h2 className="h2">New tasks</h2>
        <p className="small muted">When you add a task without a date, where should it go?</p>
        <div className="seg" role="group" aria-label="Date for new tasks">
          <button className={opts.newTaskDate === 'none' ? 'on' : ''} onClick={() => void save({ newTaskDate: 'none' })}>
            No date
          </button>
          <button className={opts.newTaskDate === 'today' ? 'on' : ''} onClick={() => void save({ newTaskDate: 'today' })}>
            Today
          </button>
        </div>
        <span className="small faint">A date you type (“friday”) or pick always wins. Tasks added on Today land on today either way.</span>
      </section>

      <section className="section" id="full-day">
        <h2 className="h2">A full day</h2>
        <p className="small muted">
          When Today has more than this many tasks, it offers to move the unstarred ones to tomorrow, and the list folds after that many.
        </p>
        <div className="seg" role="group" aria-label="Tasks for a full day">
          {[0, 6, 8, 10, 12].map((n) => (
            <button key={n} className={opts.fullDay === n ? 'on' : ''} onClick={() => void save({ fullDay: n })}>
              {n ? n : 'Off'}
            </button>
          ))}
        </div>
      </section>

      <section className="section" id="statuses">
        <ul className="rows">
          <Toggle
            label="Statuses"
            hint="Your own labels for where a task stands, like Waiting. They show on each task and in Tasks › By status."
            on={opts.statuses}
            onChange={(v) => void save({ statuses: v })}
          />
        </ul>
        {opts.statuses && <StatusEditor list={opts.statusList} onSave={(statusList) => save({ statusList })} />}
      </section>
    </>
  );
}

function StatusEditor({ list, onSave }: { list: TaskStatus[]; onSave: (l: TaskStatus[]) => unknown }) {
  // Edited here, saved as you go: names when you leave the box, everything else right away.
  const [rows, setRows] = useState(list);
  useEffect(() => setRows(list), [list]);
  const commit = (next: TaskStatus[]) => {
    setRows(next);
    if (next.some((x) => !x.label.trim())) return;
    void onSave(next.map((x) => ({ ...x, label: x.label.trim() })));
  };
  const change = (i: number, patch: Partial<TaskStatus>) => rows.map((x, j) => (j === i ? { ...x, ...patch } : x));
  const doneCount = rows.filter((x) => x.done).length;
  const openCount = rows.length - doneCount;
  const firstDone = defaultDone(rows)?.id;
  const firstOpen = defaultOpen(rows)?.id;
  const move = (i: number, d: number) => {
    const next = [...rows];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    commit(next);
  };

  return (
    <div className="status-edit">
      <p className="small muted">
        Up to {STATUS_MAX}. Choosing a status marked done checks the task off, and checking a task off sets the first done status. Reopening goes back to the
        first open one.
      </p>
      <ol className="status-list">
        {rows.map((s, i) => (
          <li key={s.id} className="status-row">
            <button
              type="button"
              className="status-swatch"
              style={{ background: s.color }}
              aria-label={`Color for ${s.label || 'this status'}. Tap for the next color.`}
              onClick={() => commit(change(i, { color: STATUS_COLORS[(STATUS_COLORS.indexOf(s.color) + 1) % STATUS_COLORS.length] }))}
            />
            <span className="status-name">
              <input
                value={s.label}
                maxLength={STATUS_LABEL_MAX}
                aria-label={`Status ${i + 1} name`}
                onChange={(e) => setRows(change(i, { label: e.target.value }))}
                onBlur={() => commit(rows)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <span className="status-meta small faint">
                {s.label.length}/{STATUS_LABEL_MAX}
                {s.id === firstOpen && ' · New and reopened tasks start here'}
                {s.id === firstDone && ' · Checked-off tasks land here'}
              </span>
            </span>
            <label className="status-done small">
              <button
                type="button"
                role="switch"
                aria-checked={s.done}
                aria-label={`${s.label} counts as done`}
                className={`switch sm${s.done ? ' on' : ''}`}
                // Keep at least one of each, so checking off and reopening always have somewhere to go.
                disabled={(s.done && doneCount === 1) || (!s.done && openCount === 1)}
                onClick={() => commit(change(i, { done: !s.done }))}
              >
                <span />
              </button>
              Done
            </label>
            <span className="status-moves">
              <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${s.label} up`}>
                <Icon name="arrowUp" size={16} />
              </button>
              <button type="button" className="icon-btn" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${s.label} down`}>
                <Icon name="arrowDown" size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={rows.length <= 2 || (s.done && doneCount === 1) || (!s.done && openCount === 1)}
                onClick={() => commit(rows.filter((_, j) => j !== i))}
                aria-label={`Remove ${s.label}`}
              >
                <Icon name="trash" size={16} />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn sm"
        disabled={rows.length >= STATUS_MAX}
        onClick={() => {
          const label = 'New status';
          const color = STATUS_COLORS.find((c) => !rows.some((x) => x.color === c)) ?? STATUS_COLORS[0];
          // New ones go just before the first done status, with the other open ones.
          const at = rows.findIndex((x) => x.done);
          const next = [...rows];
          next.splice(at < 0 ? rows.length : at, 0, { id: slug(label, rows.map((x) => x.id)), label, color, done: false });
          commit(next);
        }}
      >
        <Icon name="plus" size={14} /> {rows.length >= STATUS_MAX ? `That’s ${STATUS_MAX}, the most` : 'Add a status'}
      </button>
    </div>
  );
}
