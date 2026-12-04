import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { type TaskRef, api, friendlyDate, formatTimeFull, parseDate, taskLabel, today, useAct, useApi } from '../api';
import { Icon } from '../components/Icon';
import { MarkdownEditor, resolveTarget } from '../components/Markdown';
import { useUI } from '../ui';

type NoteRow = { id: string; kind: string; title: string; date: string | null; startTime: string | null; snippet: string };

export function NotesPage() {
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') ?? 'note';
  const [q, setQ] = useState('');
  const path = `/api/notes?kind=${kind}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`;
  const { data } = useApi<NoteRow[]>(path);
  const ui = useUI();
  return (
    <div className="page narrow">
      <header className="page-head">
        <h1 className="title">Notes</h1>
        <div className="field-row">
          <button className="btn" onClick={() => ui.openCapture('meeting')}>
            <Icon name="calendar" size={16} /> Meeting
          </button>
          <button className="btn primary" onClick={() => ui.openCapture('note')}>
            <Icon name="plus" size={16} /> Note
          </button>
        </div>
      </header>
      <div className="field-row" style={{ justifyContent: 'space-between' }}>
        <div className="seg" role="tablist">
          {[
            ['note', 'Notes'],
            ['meeting', 'Meetings'],
            ['daily', 'Daily'],
          ].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setParams({ kind: k })}>
              {l}
            </button>
          ))}
        </div>
        <input className="input" style={{ maxWidth: 260 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search notes" />
      </div>
      {data && !data.length && <p className="empty">{q ? 'No matches.' : 'Nothing here yet.'}</p>}
      <ul className="rows">
        {(data ?? []).map((n) => (
          <li key={n.id}>
            <Link to={n.kind === 'daily' ? `/daily/${n.date}` : `/notes/${n.id}`} className="row" style={{ alignItems: 'flex-start', padding: '12px 2px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500 }}>{n.kind === 'daily' ? parseDate(n.date!).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) : n.title || 'Untitled'}</div>
                {n.snippet && (
                  <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {n.snippet}
                  </div>
                )}
              </div>
              {n.kind === 'meeting' && n.date && (
                <span className="small muted" style={{ whiteSpace: 'nowrap' }}>
                  {friendlyDate(n.date)}
                  {n.startTime ? ` · ${formatTimeFull(n.startTime)}` : ''}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** /notes/new?kind=meeting&taskId=…&date=… creates the note, then opens it. */
export function NewNotePage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const act = useAct();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const kind = params.get('kind') === 'meeting' ? 'meeting' : 'note';
    const now = new Date();
    const start = `${String(Math.min(22, now.getHours() + 1)).padStart(2, '0')}:00`;
    const end = `${String(Math.min(23, now.getHours() + 2)).padStart(2, '0')}:00`;
    void act({
      path: '/api/notes',
      body: {
        kind,
        title: '',
        taskId: params.get('taskId') || null,
        ...(kind === 'meeting' ? { date: params.get('date') || today(), startTime: start, endTime: end } : {}),
        personIds: params.get('personId') ? [params.get('personId')] : undefined,
      },
    }).then((n) => nav(`/notes/${n.id}?fresh=1`, { replace: true }));
  }, [act, nav, params]);
  return null;
}

type NoteDetail = {
  note: { id: string; kind: string; title: string; body: string; date: string | null; startTime: string | null; endTime: string | null; taskId: string | null };
  people: { id: string; name: string }[];
  task: { id: string; number: string | null; title: string } | null;
  backlinks: { id: string; kind: string; title: string; date: string | null }[];
};

export function NotePage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { data } = useApi<NoteDetail>(`/api/notes/${id}`);
  const picker = useApi<TaskRef[]>('/api/tasks', ['task-picker']);
  const act = useAct();
  const nav = useNavigate();
  const ui = useUI();
  const [title, setTitle] = useState('');
  useEffect(() => setTitle(data?.note.title ?? ''), [data?.note.title]);
  if (!data) return null;
  const n = data.note;
  const save = (body: Record<string, unknown>) => act({ path: `/api/notes/${n.id}`, method: 'PATCH', body });
  const meeting = n.kind === 'meeting';

  return (
    <div className="page narrow">
      <header style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Link to={`/notes?kind=${n.kind}`} className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Icon name="back" size={14} /> {meeting ? 'Meetings' : 'Notes'}
        </Link>
        <input
          className="title-input"
          value={title}
          autoFocus={params.get('fresh') === '1'}
          placeholder={meeting ? 'Meeting name' : 'Untitled'}
          aria-label="Title"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title !== n.title && save({ title: title.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        {meeting && (
          <div className="field-row">
            <input className="input" type="date" style={{ width: 'auto' }} value={n.date ?? ''} onChange={(e) => save({ date: e.target.value || null })} aria-label="Date" />
            <input className="input" type="time" style={{ width: 'auto' }} value={n.startTime ?? ''} onChange={(e) => save({ startTime: e.target.value || null })} aria-label="Start" />
            <span className="muted">to</span>
            <input className="input" type="time" style={{ width: 'auto' }} value={n.endTime ?? ''} onChange={(e) => save({ endTime: e.target.value || null })} aria-label="End" />
          </div>
        )}
        <div className="field-row">
          <select
            className="select"
            style={{ width: 'auto', maxWidth: '100%' }}
            value={n.taskId ?? ''}
            onChange={(e) => save({ taskId: e.target.value || null })}
            aria-label="Linked task"
          >
            <option value="">No linked task</option>
            {data.task && !(picker.data ?? []).some((p) => p.id === data.task!.id) && <option value={data.task.id}>{taskLabel(data.task)}</option>}
            {(picker.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {taskLabel(p)}
              </option>
            ))}
          </select>
          {data.task && (
            <Link to={`/t/${data.task.id}`} className="btn ghost sm">
              Open task <Icon name="chevron" size={14} />
            </Link>
          )}
        </div>
        {meeting && <PeoplePicker selected={data.people} onChange={(ids) => save({ personIds: ids })} />}
      </header>

      <MarkdownEditor
        value={n.body}
        onSave={(body) => save({ body })}
        placeholder={meeting ? 'Notes, decisions, follow-ups' : 'Write something'}
        startEditing={params.get('fresh') === '1' && !!n.title}
        minHeight={260}
      />

      {data.backlinks.length > 0 && (
        <section className="section">
          <h2 className="h2">Linked from</h2>
          <ul className="rows">
            {data.backlinks.map((b) => (
              <li key={b.id}>
                <Link to={b.kind === 'daily' ? `/daily/${b.date}` : `/notes/${b.id}`} className="row">
                  <Icon name={b.kind === 'meeting' ? 'calendar' : 'notes'} size={16} />
                  <span style={{ flex: 1 }}>{b.title || b.date}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div>
        <button
          className="btn ghost danger sm"
          onClick={async () => {
            if (!confirm('Delete this note?')) return;
            await act({ path: `/api/notes/${n.id}`, method: 'DELETE' });
            ui.toast('Deleted');
            nav(`/notes?kind=${n.kind}`);
          }}
        >
          <Icon name="trash" size={14} /> Delete
        </button>
      </div>
    </div>
  );
}

function PeoplePicker({ selected, onChange }: { selected: { id: string; name: string }[]; onChange: (ids: string[]) => void }) {
  const { data: all } = useApi<{ id: string; name: string; kind: string }[]>('/api/people');
  const act = useAct();
  const [q, setQ] = useState('');
  const ids = selected.map((s) => s.id);
  const matches = q.trim() ? (all ?? []).filter((p) => !ids.includes(p.id) && p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 5) : [];
  const exact = (all ?? []).some((p) => p.name.toLowerCase() === q.trim().toLowerCase());
  return (
    <div className="field-row" style={{ alignItems: 'flex-start' }}>
      {selected.map((p) => (
        <span key={p.id} className="chip accent" style={{ fontSize: 13, padding: '4px 8px' }}>
          <Link to={`/people/${p.id}`}>{p.name}</Link>
          <button aria-label={`Remove ${p.name}`} onClick={() => onChange(ids.filter((x) => x !== p.id))} style={{ display: 'inline-grid' }}>
            <Icon name="x" size={12} />
          </button>
        </span>
      ))}
      <div style={{ position: 'relative' }}>
        <input
          className="input"
          style={{ width: 200, minHeight: 32, padding: '5px 10px' }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Add person"
          aria-label="Add person"
          onKeyDown={async (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (matches[0]) onChange([...ids, matches[0].id]);
            else if (q.trim() && !exact) {
              const p = await act({ path: '/api/people', body: { name: q.trim(), kind: 'work' } });
              onChange([...ids, p.id]);
            }
            setQ('');
          }}
        />
        {q.trim() && (
          <div className="menu" style={{ top: '100%', left: 0, marginTop: 4 }}>
            {matches.map((m) => (
              <button
                key={m.id}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange([...ids, m.id]);
                  setQ('');
                }}
              >
                {m.name}
              </button>
            ))}
            {!exact && (
              <button
                onMouseDown={async (e) => {
                  e.preventDefault();
                  const p = await act({ path: '/api/people', body: { name: q.trim(), kind: 'work' } });
                  onChange([...ids, p.id]);
                  setQ('');
                }}
              >
                <Icon name="plus" size={14} /> Add “{q.trim()}”
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function DailyPage() {
  const { date } = useParams();
  const { data } = useApi<{ body: string }>(`/api/daily/${date}`);
  const act = useAct();
  if (!data || !date) return null;
  return (
    <div className="page narrow">
      <header>
        <Link to="/notes?kind=daily" className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Icon name="back" size={14} /> Daily
        </Link>
        <h1 className="title">{parseDate(date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
      </header>
      <MarkdownEditor value={data.body} onSave={(body) => act({ path: `/api/daily/${date}`, method: 'PUT', body: { body } })} placeholder="Write about the day" minHeight={300} />
    </div>
  );
}

/** Follows a [[link]] to whatever it names. */
export function GoPage() {
  const { text } = useParams();
  const nav = useNavigate();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    void resolveTarget(text ?? '').then((to) => (to ? nav(to, { replace: true }) : setMissing(true)));
  }, [text, nav]);
  if (!missing) return null;
  return (
    <div className="page narrow">
      <p className="muted">Nothing is called “{text}” yet.</p>
      <div className="field-row">
        <button
          className="btn primary"
          onClick={async () => {
            const n = await api('/api/notes', { method: 'POST', body: { kind: 'note', title: text } });
            nav(`/notes/${n.id}`, { replace: true });
          }}
        >
          Create a note called “{text}”
        </button>
      </div>
    </div>
  );
}
