import { toBody } from '../lib/toBody';
import { type CSSProperties, forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Area, type TaskDetailData, addDays, api, friendlyDate, newId, parseDate, today, useAct, useApi } from '../api';
import { parseCapture } from '../../server/lib/capture';
import { useAreas } from '../areas';
import { sectionsOf } from '../lib/outline';
import { useDismiss, useUI } from '../ui';
import { TimeInput } from './TimeInput';
import { shiftEnd } from '../lib/clock';
import { Icon, type IconName } from './Icon';
import { AreaChips } from './AreaPick';
import { getPrefs } from '../lib/prefs';
import { REPEATS } from './ItemDrawer';
import { nextMonday } from './Items';
import { useFeatures } from '../features/registry';
import { useTaskOptions } from '../settings';
import { norm } from '../lib/settingsSearch';
import { openSetting, useSettingsSearch } from '../lib/useSettingsSearch';

/** 'meeting' is kept only for old links; events are made on the calendar now, so the form doesn't offer it. */
export type CaptureKind = 'task' | 'note' | 'meeting' | 'jot';

const KINDS: { kind: CaptureKind; label: string; icon: IconName; placeholder: string; submit: string }[] = [
  { kind: 'task', label: 'Task', icon: 'tasks', placeholder: 'What needs doing?', submit: 'Add task' },
  { kind: 'note', label: 'Note', icon: 'notes', placeholder: 'Note title', submit: 'Create note' },
  { kind: 'jot', label: 'Jot', icon: 'edit', placeholder: 'Jot something down', submit: 'Add jot' },
];

const pad = (n: number) => String(n).padStart(2, '0');
function nextHour() {
  const h = Math.min(22, new Date().getHours() + 1);
  return { start: `${pad(h)}:00`, end: `${pad(h + 1)}:00` };
}

/**
 * The one place to add things. Task (with area and day), Note, or Jot (a bullet under a section of today's note).
 * In Task, the shorthand still works: "watch: …", "g: milk", "#home", "tomorrow", "!".
 */
/** An area to start the form in, from the + rings or New menu; `seed` changes each time it's handed over. */
export type CapturePreset = { area: string | null; seed: number; /** What to make was already chosen, so the Task, Note, and Jot tabs stay hidden. */ locked?: boolean };

export const CaptureForm = forwardRef<
  HTMLInputElement,
  { kind: CaptureKind; setKind: (k: CaptureKind) => void; onDone: () => void; preset?: CapturePreset }
>(
  function CaptureForm({ kind, setKind, onDone, preset }, ref) {
    const act = useAct();
    const ui = useUI();
    const nav = useNavigate();
    const [text, setText] = useState('');
    const [area, setArea] = useState<Area | null>(preset?.area ?? (getPrefs().defaultArea || null));
    const areas = useAreas();
    useEffect(() => {
      if (preset) setArea(preset.area);
    }, [preset]);
    const [when, setWhen] = useState<string | null>(null);
    const [flagged, setFlagged] = useState(false);
    const [repeat, setRepeat] = useState('');
    const [start, setStart] = useState<string | null>(null);
    const taskOpts = useTaskOptions();
    const startsOn = useFeatures().on('startdates');
    const [date, setDate] = useState(today());
    const [{ start: from, end }, setTimes] = useState(nextHour);
    const meta = KINDS.find((k) => k.kind === kind) ?? KINDS[0];
    const t = today();
    // Jots go under a heading of today's note; the last one you picked is remembered.
    const daily = useApi<{ body: string }>(kind === 'jot' ? `/api/daily/${t}` : null, ['daily-headings', t]);
    const headings = useMemo(() => sectionsOf(daily.data?.body ?? ''), [daily.data]);
    const [heading, setHeading] = useState(() => {
      try {
        return localStorage.getItem('pos-jot-heading') ?? '';
      } catch {
        return '';
      }
    });
    const under = heading === '' || headings.includes(heading) ? heading || headings[0] || '' : headings[0] || '';
    const pickHeading = (h: string) => {
      setHeading(h);
      try {
        localStorage.setItem('pos-jot-heading', h);
      } catch {}
    };

    const newOnToday = taskOpts.newTaskDate === 'today';
    /** Adds it and closes at once; the save happens in the background (and waits out a bad signal). */
    const submit = () => {
      if (!text.trim()) return;
      const id = newId();
      const body =
        kind === 'task'
          ? {
              id,
              kind,
              text,
              ...(area ? { area } : {}),
              ...(when ? { dueDate: when } : {}),
              ...(flagged ? { flagged: true } : {}),
              ...(repeat ? { recurrence: repeat } : {}),
              ...(start ? { startDate: start } : {}),
            }
          : kind === 'meeting'
            ? { id, kind, text, meetingDate: date, startTime: from || null, endTime: end || null }
            : kind === 'jot'
              ? { id, kind, text, heading: under || null }
              : { id, kind, text, ...(area ? { area } : {}) };
      act({ path: '/api/capture', body }).catch((e) => ui.toast((e as Error).message));
      const typed = text;
      setText('');
      setArea(preset?.area ?? (getPrefs().defaultArea || null));
      setWhen(null);
      setFlagged(false);
      setRepeat('');
      setStart(null);
      onDone();
      if (kind === 'jot') return ui.toast(under ? `Added under ${under}` : 'Added to today’s note');
      if (kind === 'note' || kind === 'meeting') return nav(`/notes/${id}?fresh=1`);
      // Read it the way the server will, to say where it went.
      const parsed = parseCapture(typed, t, areas.areas);
      if (parsed.kind === 'list') return ui.toast(`Added to ${parsed.list}`);
      if (parsed.kind === 'note') return nav(`/notes/${id}?fresh=1`);
      const due = when ?? (parsed.kind === 'task' ? (parsed.dueDate ?? (newOnToday ? t : null)) : null);
      const inArea = area ?? (parsed.kind === 'task' ? parsed.area : null);
      ui.toast(`Added to ${due === t ? 'Today' : due ? friendlyDate(due) : inArea ? areas.name(inArea) : 'Tasks'}`);
    };

    // What the words already say (a #tag or "friday"), shown on the chips until you tap one yourself.
    const read = useMemo(() => (text.trim() && (kind === 'task' || kind === 'note') ? parseCapture(text, t, areas.areas) : null), [text, kind, t, areas.areas]);
    const shownArea = area ?? (read && 'area' in read ? (read.area ?? null) : null);
    const shownWhen = when ?? (read && read.kind === 'task' ? (read.dueDate ?? null) : null);
    const sat = addDays(t, (6 - parseDate(t).getDay() + 7) % 7);
    const dueChoices: [string, string][] = [
      ['Today', t],
      ['Tomorrow', addDays(t, 1)],
      ...(sat !== t && sat !== addDays(t, 1) ? ([['This weekend', sat]] as [string, string][]) : []),
      ['Next week', nextMonday()],
    ];
    const picked = !!shownWhen && !dueChoices.some(([, d]) => d === shownWhen);

    return (
      <form
        className="capture-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {preset?.locked ? (
          <h2 className="sheet-title">
            <Icon name={meta.icon} size={17} /> New {meta.label.toLowerCase()}
          </h2>
        ) : (
        <div className="seg capture-kinds" role="tablist" aria-label="What to add">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="tab"
              aria-selected={kind === k.kind}
              className={kind === k.kind ? 'on' : ''}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setKind(k.kind)}
            >
              <Icon name={k.icon} size={15} /> {k.label}
            </button>
          ))}
        </div>
        )}
        <input
          ref={ref}
          className="capture-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={meta.placeholder}
          aria-label={meta.placeholder}
          enterKeyHint="done"
          autoComplete="off"
        />
        {(kind === 'task' || kind === 'note') && (
          <AreaChips value={shownArea} onPick={setArea} none={{ onNone: () => setArea(null) }} label={`Area for this ${meta.label.toLowerCase()}`} />
        )}
        {kind === 'task' && (
          <>
            <div className="chip-row" role="group" aria-label="Due">
              {dueChoices.map(([label, d]) => (
                <button
                  key={label}
                  type="button"
                  className={`pill${shownWhen === d ? ' on' : ''}`}
                  aria-pressed={shownWhen === d}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setWhen(when === d ? null : d)}
                >
                  {label}
                </button>
              ))}
              <label className={`pill pick-pill${picked ? ' on' : ''}`}>
                <Icon name="calendar" size={13} /> {picked ? friendlyDate(shownWhen!) : 'Pick a date'}
                <input type="date" value={when ?? ''} onChange={(e) => setWhen(e.target.value || null)} aria-label="Pick a due date" />
              </label>
            </div>
            {(taskOpts.priority || taskOpts.repeat || startsOn) && (
              <div className="chip-row capture-extras" role="group" aria-label="More for this task">
                {taskOpts.priority && (
                  <button
                    type="button"
                    className={`pill quiet${flagged ? ' on' : ''}`}
                    aria-pressed={flagged}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setFlagged((f) => !f)}
                  >
                    <Icon name="flag" size={13} /> Priority
                  </button>
                )}
                {taskOpts.repeat && (
                  <label className={`pill quiet pick-pill${repeat ? ' on' : ''}`}>
                    <Icon name="repeat" size={13} /> {repeat ? REPEATS.find(([v]) => v === repeat)?.[1] : 'Repeat'}
                    <select value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-label="Repeat">
                      {REPEATS.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {startsOn && (
                  <label className={`pill quiet pick-pill${start ? ' on' : ''}`}>
                    <Icon name="arrowRight" size={13} /> {start ? `Starts ${friendlyDate(start)}` : 'Start'}
                    <input type="date" value={start ?? ''} max={shownWhen ?? undefined} onChange={(e) => setStart(e.target.value || null)} aria-label="Start date" />
                  </label>
                )}
              </div>
            )}
          </>
        )}
        {kind === 'jot' && headings.length > 0 && (
          <div className="chip-row" aria-label="Under heading">
            {headings.map((h) => (
              <button key={h} type="button" className={`pill${under === h ? ' on' : ''}`} onPointerDown={(e) => e.preventDefault()} onClick={() => pickHeading(h)}>
                {h}
              </button>
            ))}
          </div>
        )}
        {kind === 'meeting' && (
          <div className="meeting-fields">
            <input className="input date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
            <TimeInput value={from} onChange={(v) => setTimes({ start: v, end: shiftEnd(from, end, v) })} aria-label="Start" />
            <span className="muted">to</span>
            <TimeInput value={end} from={from} onChange={(v) => setTimes({ start: from, end: v })} aria-label="End" />
          </div>
        )}
        <div className="field-row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn primary" type="submit" disabled={!text.trim()}>
            {meta.submit}
          </button>
        </div>
      </form>
    );
  },
);

/** Bottom sheet for the + button on iPhone. Stays mounted so the keyboard opens on the same tap. */
export const CaptureSheet = forwardRef<
  HTMLInputElement,
  { open: boolean; kind: CaptureKind; setKind: (k: CaptureKind) => void; onClose: () => void; preset?: CapturePreset }
>(
  function CaptureSheet({ open, kind, setKind, onClose, preset }, ref) {
    const [lift, setLift] = useState(0);
    useDismiss(open, onClose);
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
        <div className={`sheet-capture${open ? ' open' : ''}`} style={{ bottom: lift, paddingBottom: lift ? 12 : undefined }} aria-hidden={!open}>
          <CaptureForm
            ref={ref}
            kind={kind}
            setKind={setKind}
            preset={preset}
            onDone={() => {
              onClose();
              (document.activeElement as HTMLElement | null)?.blur();
            }}
          />
        </div>
      </>
    );
  },
);

/** Centered panel for desktop (N or the New button). */
export function CaptureModal({
  kind,
  setKind,
  onClose,
  preset,
}: {
  kind: CaptureKind;
  setKind: (k: CaptureKind) => void;
  onClose: () => void;
  preset?: CapturePreset;
}) {
  const input = useRef<HTMLInputElement>(null);
  useDismiss(true, onClose);
  useEffect(() => input.current?.focus(), [kind]);
  return toBody(
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Add" style={{ padding: 16 }}>
        <CaptureForm ref={input} kind={kind} setKind={setKind} onDone={onClose} preset={preset} />
      </div>
    </div>
  );
}

type Result = { type: string; id: string; title: string; sub?: string; listId?: string; personId?: string | null; section?: string };

const JUMPS: { label: string; to: string; icon: IconName }[] = [
  { label: 'Today', to: '/', icon: 'today' },
  { label: 'Tasks', to: '/tasks', icon: 'tasks' },
  { label: 'Calendar', to: '/calendar', icon: 'calendar' },
  { label: 'Notes', to: '/notes', icon: 'notes' },
  { label: 'People', to: '/people', icon: 'people' },
  { label: 'Hobbies', to: '/hobbies', icon: 'hobbies' },
  { label: 'Settings', to: '/settings', icon: 'settings' },
];

const TYPE_ICON: Record<string, IconName> = { task: 'tasks', note: 'notes', person: 'user', listItem: 'list' };

export function Palette({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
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
  const newThing = (k: CaptureKind) => {
    onClose();
    ui.openCapture(k);
  };

  const settingHits = useSettingsSearch(q, 5);
  type Option = { key: string; label: string; sub?: string; icon: IconName; color?: string; run: () => void };
  const settingOptions: Option[] = settingHits.map((d) => ({
    key: `setting-${d.id}`,
    label: d.title,
    sub: d.path.join(' › '),
    icon: d.icon as IconName,
    color: d.color,
    run: () => {
      onClose();
      openSetting(d, nav);
    },
  }));
  // A setting whose name starts with what you typed goes first; otherwise your own stuff leads.
  const settingsFirst = !!settingHits[0] && norm(settingHits[0].title).startsWith(norm(q));
  const contentOptions: Option[] = results.map((r) => ({
        key: `${r.type}-${r.id}`,
        label: r.title,
        sub: r.sub,
        icon: TYPE_ICON[r.type] ?? 'notes',
        run: () => {
          if (r.type === 'note') go(`/notes/${r.id}`);
          else if (r.type === 'person') go(`/people/${r.id}`);
          else if (r.type === 'listItem') go(r.personId ? `/people/${r.personId}` : r.section === 'home' ? '/groceries' : '/hobbies');
          else if (r.type === 'task') {
            onClose();
            void api<TaskDetailData>(`/api/tasks/${r.id}`).then((d) => ui.openItem(d.task));
          }
        },
      }));
  const options: Option[] = q.trim()
    ? settingsFirst
      ? [...settingOptions, ...contentOptions]
      : [...contentOptions, ...settingOptions]
    : [
        { key: 'new-task', label: 'New task', icon: 'tasks', run: () => newThing('task') },
        { key: 'new-note', label: 'New note', icon: 'notes', run: () => newThing('note') },
        { key: 'new-event', label: 'New event', icon: 'calendar', run: () => go('/calendar?new=1') },
        ...JUMPS.map((j) => ({ key: j.to, label: j.label, icon: j.icon, run: () => go(j.to) })),
      ];

  useEffect(() => setSel(0), [q, results.length, settingHits.length]);

  return toBody(
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Search">
        <div className="palette-input">
          <Icon name="search" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search or jump to anything"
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
          {q.trim() && !options.length && <p className="empty" style={{ padding: '10px 12px' }}>Nothing found. Try another word.</p>}
          {options.map((o, i) => (
            <button key={o.key} className={`palette-item${i === sel ? ' sel' : ''}${o.color ? ' setting' : ''}`} style={o.color ? ({ '--group': o.color } as CSSProperties) : undefined} onMouseEnter={() => setSel(i)} onClick={() => o.run()} role="option" aria-selected={i === sel}>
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
