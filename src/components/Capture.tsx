import { forwardRef, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AREA_LABEL, type Area, api, friendlyDate, today, useAct } from '../api';
import { useDismiss, useUI } from '../ui';
import { Icon, type IconName } from './Icon';

function useCapture() {
  const act = useAct();
  const ui = useUI();
  const nav = useNavigate();
  return async (text: string) => {
    const r = await act({ path: '/api/capture', body: { text } });
    if (r.kind === 'list') ui.toast(`Added to ${r.list}`);
    else if (r.kind === 'note') {
      ui.toast('Note created');
      nav(`/notes/${r.note.id}`);
    } else {
      const t = r.task as { dueDate: string | null; area: Area | null };
      ui.toast(
        t.dueDate === today() ? 'Added to Today' : t.dueDate ? `Added for ${friendlyDate(t.dueDate)}` : t.area ? `Added to ${AREA_LABEL[t.area]}` : 'Added to Inbox',
      );
    }
  };
}

export const CaptureBar = forwardRef<HTMLInputElement>(function CaptureBar(_, ref) {
  const capture = useCapture();
  const [v, setV] = useState('');
  return (
    <form
      className="capture"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!v.trim()) return;
        const text = v;
        setV('');
        await capture(text);
      }}
    >
      <Icon name="plus" size={16} stroke={2} />
      <input ref={ref} value={v} onChange={(e) => setV(e.target.value)} placeholder="Add a task, note, or idea" aria-label="Quick capture" />
      <kbd>N</kbd>
    </form>
  );
});

/** Bottom sheet for the + button on iPhone. Stays mounted so the keyboard opens on the same tap. */
export const CaptureSheet = forwardRef<HTMLInputElement, { open: boolean; onClose: () => void }>(function CaptureSheet({ open, onClose }, ref) {
  const capture = useCapture();
  const [v, setV] = useState('');
  const [lift, setLift] = useState(0);
  useDismiss(open, onClose);
  // Keep the sheet above the iPhone keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !open) return setLift(0);
    const on = () => setLift(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    on();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
    };
  }, [open]);
  return (
    <>
      {open && <div className="scrim" onClick={onClose} />}
      <form
        style={{ bottom: lift, paddingBottom: lift ? 12 : undefined }}
        className={`sheet-capture${open ? ' open' : ''}`}
        aria-hidden={!open}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!v.trim()) return;
          const text = v;
          setV('');
          onClose();
          (document.activeElement as HTMLElement | null)?.blur();
          await capture(text);
        }}
      >
        <input
          ref={ref}
          value={v}
          onChange={(e) => setV(e.target.value)}
          placeholder="Add a task, note, or idea"
          aria-label="Quick capture"
          enterKeyHint="done"
          tabIndex={open ? 0 : -1}
        />
        <div className="field-row" style={{ justifyContent: 'space-between' }}>
          <span className="small faint">watch: · read: · g: · #home · tomorrow</span>
          <button className="btn primary sm" type="submit">
            Add
          </button>
        </div>
      </form>
    </>
  );
});

type Result = { type: string; id: string; title: string; sub?: string; projectId?: string | null; listId?: string; personId?: string | null; section?: string };

const JUMPS: { label: string; to: string; icon: IconName }[] = [
  { label: 'Today', to: '/', icon: 'today' },
  { label: 'Inbox', to: '/inbox', icon: 'inbox' },
  { label: 'Review', to: '/review', icon: 'review' },
  { label: 'Tasks', to: '/tasks', icon: 'tasks' },
  { label: 'Notes', to: '/notes', icon: 'notes' },
  { label: 'People', to: '/people', icon: 'people' },
  { label: 'Hobbies', to: '/hobbies', icon: 'hobbies' },
  { label: 'Settings', to: '/settings', icon: 'settings' },
];

const TYPE_ICON: Record<string, IconName> = { project: 'folder', task: 'tasks', note: 'notes', person: 'user', listItem: 'list' };

export function Palette({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const capture = useCapture();
  const ui = useUI();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useDismiss(true, onClose);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (!q.trim()) return setResults([]);
    const h = window.setTimeout(async () => setResults(await api<Result[]>(`/api/search?q=${encodeURIComponent(q.trim())}`)), 140);
    return () => window.clearTimeout(h);
  }, [q]);

  const go = (to: string) => {
    onClose();
    nav(to);
  };

  type Option = { key: string; label: string; sub?: string; icon: IconName; run: () => void };
  const options: Option[] = q.trim()
    ? [
        {
          key: 'add',
          label: `Add “${q.trim()}”`,
          sub: 'Capture',
          icon: 'plus',
          run: async () => {
            onClose();
            await capture(q.trim());
          },
        },
        ...results.map((r) => ({
          key: `${r.type}-${r.id}`,
          label: r.title,
          sub: r.sub,
          icon: TYPE_ICON[r.type] ?? 'notes',
          run: () => {
            if (r.type === 'project') go(`/projects/${r.id}`);
            else if (r.type === 'note') go(`/notes/${r.id}`);
            else if (r.type === 'person') go(`/people/${r.id}`);
            else if (r.type === 'listItem') go(r.personId ? `/people/${r.personId}` : r.section === 'home' ? '/tasks/home' : '/hobbies');
            else if (r.type === 'task') {
              onClose();
              void api(`/api/tasks/${r.id}`).then((t) => ui.openItem(t));
            }
          },
        })),
      ]
    : [
        ...JUMPS.map((j) => ({ key: j.to, label: j.label, icon: j.icon, run: () => go(j.to) })),
        { key: 'new-note', label: 'New note', icon: 'notes' as IconName, run: () => go('/notes/new') },
        { key: 'new-meeting', label: 'New meeting', icon: 'calendar' as IconName, run: () => go('/notes/new?kind=meeting') },
        { key: 'new-project', label: 'New project', icon: 'folder' as IconName, run: () => go('/tasks?new=project') },
      ];

  useEffect(() => setSel(0), [q, results.length]);

  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Search">
        <div className="palette-input">
          <Icon name="search" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search, capture, or jump to anything"
            aria-label="Search"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(options.length - 1, s + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                options[sel]?.run();
              }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="palette-list" role="listbox">
          {options.map((o, i) => (
            <button key={o.key} className={`palette-item${i === sel ? ' sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => o.run()} role="option" aria-selected={i === sel}>
              <Icon name={o.icon} size={16} />
              <span className="grow">{o.label}</span>
              {o.sub && <span className="small faint">{o.sub}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
