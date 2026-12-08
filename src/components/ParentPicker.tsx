import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useApi } from '../api';
import { useAreas } from '../areas';
import { Icon } from './Icon';

type Candidate = { id: string; title: string; area: string | null };

/**
 * "Part of": pick the task this one belongs to. Only open and waiting top-level tasks from the same
 * area are offered, so the list stays short, and a search box narrows it further.
 */
export function ParentPicker({
  taskId,
  area,
  value,
  onChange,
}: {
  taskId: string;
  area: string | null;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const areas = useAreas();
  const key = area ?? 'none';
  const qs = new URLSearchParams({ area: key, exclude: taskId, ...(value ? { include: value } : {}) });
  const { data } = useApi<Candidate[]>(`/api/tasks/parents?${qs}`, ['task-parents', key, taskId, value ?? '']);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = data?.find((x) => x.id === value);
  const where = area ? areas.name(area) : 'No area';

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter((x) => !needle || x.title.toLowerCase().includes(needle));
  }, [data, q]);

  // Close on a tap outside the picker. (Closing on blur dropped taps on phones: the list vanished before the tap landed.)
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
    setQ('');
  };

  if (!open)
    return (
      <button type="button" className="select parent-current" aria-haspopup="listbox" onClick={() => setOpen(true)}>
        <span className={current ? '' : 'muted'}>{current ? current.title : 'Nothing (stands on its own)'}</span>
        <Icon name="chevron" size={14} />
      </button>
    );

  return (
    <div
      className="parent-picker"
      ref={box}
    >
      <input
        className="input"
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (e.key === 'Enter') {
            e.preventDefault();
            if (shown[0]) pick(shown[0].id);
          }
        }}
        placeholder={`Search tasks in ${where}`}
        aria-label={`Search tasks in ${where}`}
        aria-controls={listId}
      />
      <ul className="parent-list" id={listId} role="listbox" aria-label="Part of">
        <li>
          <button type="button" role="option" aria-selected={!value} className={!value ? 'on' : ''} onClick={() => pick(null)}>
            Nothing (stands on its own)
          </button>
        </li>
        {shown.map((x) => (
          <li key={x.id}>
            <button type="button" role="option" aria-selected={x.id === value} className={x.id === value ? 'on' : ''} onClick={() => pick(x.id)}>
              {x.title}
            </button>
          </li>
        ))}
        {data && !shown.length && <li className="parent-empty">{q ? 'No open tasks match that.' : `No other open tasks in ${where}.`}</li>}
      </ul>
    </div>
  );
}
