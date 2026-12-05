import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  type Status,
  type TaskDetailData,
  type TaskItem,
  type TaskRef,
  addDays,
  friendlyDate,
  nextWeekday,
  taskLabel,
  today,
  useAct,
  useRemove,
  useApi,
} from '../api';
import { useAreas } from '../areas';
import { useDismiss, useUI } from '../ui';
import { Icon } from './Icon';
import { PageHeader } from './PageHeader';
import { AddTask, ItemList } from './Items';
import { NoteEditor } from './OutlineEditor';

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
        <button key={label} type="button" className={`btn sm${value === d ? ' primary' : ''}`} onClick={() => onChange(value === d ? null : d)}>
          {label}
        </button>
      ))}
      <label className={`btn sm${value && !opts.some(([, d]) => d === value) ? ' primary' : ''}`} style={{ position: 'relative' }}>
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

/** Edit an A-number in place. */
export function NumberEditor({ task, compact }: { task: Pick<TaskItem, 'id' | 'number'>; compact?: boolean }) {
  const act = useAct();
  const ui = useUI();
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(task.number ?? '');
  useEffect(() => setV(task.number ?? ''), [task.number]);
  if (!editing)
    return (
      <button className={`chip num${compact ? '' : ' lg'}`} onClick={() => setEditing(true)} aria-label={task.number ? `Edit number ${task.number}` : 'Add a number'}>
        {task.number ?? 'Add number'}
        <Icon name="edit" size={11} stroke={2} />
      </button>
    );
  const save = async (value: string | null) => {
    try {
      await act({ path: `/api/tasks/${task.id}`, method: 'PATCH', body: { number: value } });
      setEditing(false);
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  return (
    <form
      className="field-row"
      style={{ flexWrap: 'nowrap' }}
      onSubmit={(e) => {
        e.preventDefault();
        void save(v.trim() || null);
      }}
    >
      <input className="input" style={{ width: 120, padding: '4px 8px', minHeight: 30, fontVariantNumeric: 'tabular-nums' }} autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="A260001" aria-label="A-number" />
      <button className="btn sm primary" type="submit">
        Save
      </button>
      {task.number && (
        <button type="button" className="btn sm ghost" onClick={() => save(null)}>
          Remove
        </button>
      )}
      <button type="button" className="btn sm ghost" onClick={() => setEditing(false)}>
        Cancel
      </button>
    </form>
  );
}

export function TaskDetail({ id, initial, onClose, asPage }: { id: string; initial?: TaskItem; onClose?: () => void; asPage?: boolean }) {
  const act = useAct();
  const remove = useRemove();
  const areas = useAreas();
  const ui = useUI();
  const nav = useNavigate();
  const { data } = useApi<TaskDetailData>(`/api/tasks/${id}`, ['task', id]);
  const top = useApi<TaskRef[]>('/api/tasks', ['task-picker']);
  const [local, setLocal] = useState<Partial<TaskItem>>({});
  const base = data?.task ?? (initial?.title !== undefined ? initial : undefined);
  const t = base ? ({ ...base, ...local } as TaskItem) : null;
  const [title, setTitle] = useState(base?.title ?? '');
  const titleRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setLocal({}), [data]);
  useEffect(() => setTitle(base?.title ?? ''), [base?.title]);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  if (!t) return null;
  const isSub = !!t.parentId;
  const subs = data?.subtasks ?? [];
  const canNest = !isSub && !t.number && subs.length === 0;

  const save = async (body: Partial<TaskItem>) => {
    setLocal((x) => ({ ...x, ...body }));
    try {
      const r = await act({ path: `/api/tasks/${t.id}`, method: 'PATCH', body });
      if (r.rolledTo) ui.toast(`Done. Next one ${friendlyDate(r.rolledTo).toLowerCase()}.`);
    } catch (e) {
      setLocal({});
      ui.toast((e as Error).message);
    }
  };

  const fields = (
    <>
      <div className="field">
        <span className="label">When</span>
        <DateButtons value={t.dueDate} onChange={(d) => save({ dueDate: d })} />
      </div>

      <div className="field">
        <span className="label">Status</span>
        <div className="seg" role="group" aria-label="Status">
          {(['open', 'waiting', 'someday'] as Status[]).map((s) => (
            <button key={s} type="button" className={t.status === s ? 'on' : ''} onClick={() => save({ status: s })}>
              {s === 'open' ? 'To do' : s === 'waiting' ? 'Waiting' : 'Someday'}
            </button>
          ))}
        </div>
      </div>

      {!isSub && (
        <div className="field">
          <span className="label">Area</span>
          <div className="chip-row wrap" role="group" aria-label="Area">
            {areas.areas.map((a) => (
              <button
                key={a.id}
                type="button"
                className={`pill area-pill${t.area === a.id ? ' on' : ''}`}
                style={{ '--area': a.color } as CSSProperties}
                aria-pressed={t.area === a.id}
                onClick={() => save({ area: t.area === a.id ? null : a.id })}
              >
                <Icon name={areas.icon(a.id)} size={14} /> {a.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {(canNest || isSub) && (
        <div className="field">
          <label htmlFor={`parent-${t.id}`}>Part of</label>
          <select
            id={`parent-${t.id}`}
            className="select"
            value={t.parentId ?? ''}
            onChange={(e) => save({ parentId: e.target.value || null })}
          >
            <option value="">Nothing (stands on its own)</option>
            {(top.data ?? [])
              .filter((x) => x.id !== t.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {taskLabel(x)}
                  {!x.number && x.area ? ` (${areas.name(x.area)})` : ''}
                </option>
              ))}
          </select>
        </div>
      )}

      <div className="field-row">
        <div className="field" style={{ flex: '1 1 180px' }}>
          <label htmlFor={`rep-${t.id}`}>Repeat</label>
          <select id={`rep-${t.id}`} className="select" value={t.recurrence ?? ''} onChange={(e) => save({ recurrence: e.target.value || null })}>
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
          <NoteEditor key={t.id} value={t.body} onSave={(body) => save({ body })} foldKey={`task:${t.id}`} placeholder="Add notes" minHeight={90} />
        </div>
      </div>

      {!isSub && (
        <div className="field">
          <span className="label">
            Sub-tasks {subs.length > 0 && <span className="faint">{subs.filter((s) => s.status === 'done').length}/{subs.length}</span>}
          </span>
          <ItemList items={subs} showParent={false} showArea={false} reorderable />
          <AddTask defaults={{ parentId: t.id }} placeholder="Add a sub-task" />
        </div>
      )}

      {!isSub && (
        <div className="field">
          <span className="label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Notes and meetings
            <span style={{ flex: 1 }} />
            <button className="btn ghost sm" onClick={() => nav(`/notes/new?taskId=${t.id}`)}>
              <Icon name="plus" size={14} /> Note
            </button>
            <button className="btn ghost sm" onClick={() => nav(`/notes/new?kind=meeting&taskId=${t.id}`)}>
              <Icon name="plus" size={14} /> Meeting
            </button>
          </span>
          {data && !data.notes.length && <p className="empty" style={{ padding: '4px 2px' }}>Nothing linked yet.</p>}
          <ul className="rows">
            {(data?.notes ?? []).map((n) => (
              <li key={n.id}>
                <Link to={`/notes/${n.id}`} className="row" onClick={onClose}>
                  <Icon name={n.kind === 'meeting' ? 'calendar' : 'notes'} size={16} />
                  <span className="row-title">{n.title || n.date || 'Untitled'}</span>
                  {n.date && <span className="small muted">{friendlyDate(n.date)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="field-row" style={{ marginTop: 'auto', justifyContent: 'space-between', paddingTop: 8 }}>
        <button
          className="btn primary"
          onClick={async () => {
            await save({ status: t.status === 'done' ? 'open' : 'done' });
            if (t.status !== 'done' && !t.recurrence) onClose?.();
          }}
        >
          <Icon name="check" size={16} /> {t.status === 'done' ? 'Reopen' : 'Mark done'}
        </button>
        <button
          className="btn ghost danger"
          onClick={async () => {
            if (onClose) onClose();
            else nav(-1);
            remove(`/api/tasks/${t.id}`, t.id, subs.length ? `Deleted with ${subs.length} sub-task${subs.length === 1 ? '' : 's'}` : 'Task deleted').catch(() =>
              ui.toast("Couldn't delete that task. Try again."),
            );
          }}
        >
          <Icon name="trash" size={16} /> Delete
        </button>
      </div>
    </>
  );

  const chip = isSub ? (
    <button className="chip" onClick={() => ui.openItem({ id: t.parentId! } as TaskItem)}>
      <Icon name="corner" size={11} stroke={2} /> Part of {t.parentNumber ?? t.parentTitle}
    </button>
  ) : t.number || areas.numbered(t.area) ? (
    <NumberEditor task={t} />
  ) : null;

  if (asPage) {
    return (
      <div className="detail">
        <PageHeader
          back={t.area ? { to: `/tasks/${t.area}`, label: areas.name(t.area) } : { to: '/tasks', label: 'Tasks' }}
          title={
            <input
              className="title-input"
              value={title}
              aria-label="Title"
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => title.trim() && title !== t.title && save({ title: title.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          }
        />
        {chip && <div className="detail-top">{chip}</div>}
        {fields}
      </div>
    );
  }

  return (
    <div className="detail">
      <div className="detail-top">
        {chip ?? <span />}
        <span style={{ flex: 1 }} />
        <Link to={`/t/${t.id}`} className="icon-btn" aria-label="Open as page" onClick={onClose}>
          <Icon name="expand" size={16} />
        </Link>
        {onClose && (
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        )}
      </div>

      <textarea
        ref={titleRef}
        className="title-input detail-title"
        rows={1}
        value={title}
        aria-label="Title"
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))}
        onBlur={() => title.trim() && title !== t.title && save({ title: title.trim() })}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLTextAreaElement).blur()}
      />

      {fields}
    </div>
  );
}

export function TaskDrawer({ task, onClose }: { task: TaskItem; onClose: () => void }) {
  useDismiss(true, onClose);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer" role="dialog" aria-label="Task">
        <TaskDetail key={task.id} id={task.id} initial={task} onClose={onClose} />
      </div>
    </div>
  );
}
