import { useEffect, useRef, useState } from 'react';
import { AREAS, AREA_LABEL, type ProjectItem, type Status, type TaskItem, addDays, friendlyDate, nextWeekday, today, useAct, useApi } from '../api';
import { useDismiss, useUI } from '../ui';
import { Icon } from './Icon';
import { MarkdownEditor } from './Markdown';

export const REPEATS: [string, string][] = [
  ['', 'Doesn’t repeat'],
  ['daily', 'Every day'],
  ['weekdays', 'Weekdays'],
  ['weekly', 'Every week'],
  ['every:2:weeks', 'Every 2 weeks'],
  ['monthly', 'Every month'],
];

export function DateButtons({ value, onChange, allowClear = true }: { value: string | null; onChange: (d: string | null) => void; allowClear?: boolean }) {
  const t = today();
  const opts: [string, string][] = [
    ['Today', t],
    ['Tomorrow', addDays(t, 1)],
    ['Next week', nextWeekday(t, 1)],
  ];
  return (
    <div className="field-row">
      {opts.map(([label, d]) => (
        <button key={label} type="button" className={`btn sm${value === d ? ' primary' : ''}`} onClick={() => onChange(d)}>
          {label}
        </button>
      ))}
      <label className="btn sm" style={{ position: 'relative' }}>
        {value && !opts.some(([, d]) => d === value) ? friendlyDate(value) : 'Pick a date'}
        <input
          type="date"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || null)}
          style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
          aria-label="Pick a date"
        />
      </label>
      {allowClear && value && (
        <button type="button" className="btn sm ghost" onClick={() => onChange(null)}>
          No date
        </button>
      )}
    </div>
  );
}

export function TaskDrawer({ task, onClose }: { task: TaskItem; onClose: () => void }) {
  const act = useAct();
  const ui = useUI();
  const [t, setT] = useState(task);
  const [title, setTitle] = useState(task.title);
  const projects = useApi<ProjectItem[]>('/api/projects');
  const ref = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useDismiss(true, onClose);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  useEffect(() => {
    setT(task);
    setTitle(task.title);
  }, [task]);

  const save = async (body: Partial<TaskItem>) => {
    setT((x) => ({ ...x, ...body }) as TaskItem);
    try {
      await act({ path: `/api/tasks/${t.id}`, method: 'PATCH', body });
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };

  const setStatus = (s: Status) => save({ status: s });

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer" ref={ref} role="dialog" aria-label="Task">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <textarea
            ref={titleRef}
            className="title-input"
            style={{ fontSize: 20, resize: 'none', minHeight: 32, overflow: 'hidden' }}
            rows={1}
            value={title}
            aria-label="Title"
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))}
            onBlur={() => title.trim() && title !== t.title && save({ title: title.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLTextAreaElement).blur()}
          />
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>

        <div className="field">
          <span className="label">When</span>
          <DateButtons value={t.dueDate} onChange={(d) => save({ dueDate: d })} />
        </div>

        <div className="field">
          <span className="label">Status</span>
          <div className="seg" role="group" aria-label="Status">
            {(['open', 'waiting', 'someday'] as Status[]).map((s) => (
              <button key={s} type="button" className={t.status === s ? 'on' : ''} onClick={() => setStatus(s)}>
                {s === 'open' ? 'To do' : s === 'waiting' ? 'Waiting' : 'Someday'}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="proj">Project</label>
          <select
            id="proj"
            className="select"
            value={t.projectId ?? ''}
            onChange={(e) => save({ projectId: e.target.value || null, ...(e.target.value ? { area: null } : {}) })}
          >
            <option value="">None</option>
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.number ? `${p.number} ${p.title}` : `${p.title} (${AREA_LABEL[p.area]})`}
              </option>
            ))}
          </select>
        </div>

        {!t.projectId && (
          <div className="field">
            <span className="label">Area</span>
            <div className="seg" role="group" aria-label="Area">
              {AREAS.map((a) => (
                <button key={a} type="button" className={t.area === a ? 'on' : ''} onClick={() => save({ area: a })}>
                  {AREA_LABEL[a]}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="field-row">
          <div className="field" style={{ flex: '1 1 180px' }}>
            <label htmlFor="rep">Repeat</label>
            <select id="rep" className="select" value={t.recurrence ?? ''} onChange={(e) => save({ recurrence: e.target.value || null })}>
              {REPEATS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={`btn${t.flagged ? ' primary' : ''}`}
            style={{ alignSelf: 'flex-end' }}
            onClick={() => save({ flagged: !t.flagged })}
            aria-pressed={t.flagged}
          >
            <Icon name="flag" size={16} /> Priority
          </button>
        </div>

        <div className="field">
          <span className="label">Notes</span>
          <div className="card" style={{ padding: '10px 12px' }}>
            <MarkdownEditor value={t.body} onSave={(body) => save({ body })} placeholder="Add notes" minHeight={90} />
          </div>
        </div>

        <div className="field-row" style={{ marginTop: 'auto', justifyContent: 'space-between' }}>
          <button
            className="btn primary"
            onClick={async () => {
              await setStatus(t.status === 'done' ? 'open' : 'done');
              onClose();
            }}
          >
            <Icon name="check" size={16} /> {t.status === 'done' ? 'Reopen' : 'Mark done'}
          </button>
          <button
            className="btn ghost danger"
            onClick={async () => {
              if (!confirm('Delete this task?')) return;
              await act({ path: `/api/tasks/${t.id}`, method: 'DELETE' });
              onClose();
            }}
          >
            <Icon name="trash" size={16} /> Delete
          </button>
        </div>
      </div>
    </div>
  );
}
