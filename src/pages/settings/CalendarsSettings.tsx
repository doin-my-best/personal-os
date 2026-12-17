import { useState } from 'react';
import { useAct, useApi } from '../../api';
import { Icon } from '../../components/Icon';


type CalendarRow = { id: string; name: string; color: string; link: string };


export const CAL_COLORS = ['#3E5FCB', '#1F6F68', '#C2417A', '#B4532A', '#7A4FB5', '#2F7D32'];

/** Google calendars by their private iCal links. Read-only; the link is never shown again in full. */
export function CalendarsSection() {
  const { data: cals } = useApi<CalendarRow[]>('/api/calendars');
  const act = useAct();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [color, setColor] = useState(CAL_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const nextColor = (c: string) => CAL_COLORS[(CAL_COLORS.indexOf(c) + 1) % CAL_COLORS.length];

  return (
    <section className="section" id="calendars" style={{ gap: 10 }}>
      <h2 className="h2">Connected calendars</h2>
      <p className="small muted">
        Optional. Your own events live in the app’s calendar. Connect a Google or iCloud calendar to see its events alongside them. Connected calendars are read-only.
      </p>
      {!!cals?.length && (
        <ul className="rows">
          {cals.map((c) => (
            <li key={c.id} className="row" style={{ gap: 12 }}>
              <button
                className="cal-swatch"
                style={{ background: c.color }}
                aria-label={`Change ${c.name}'s color`}
                onClick={() => act({ path: `/api/calendars/${c.id}`, method: 'PATCH', body: { color: nextColor(c.color) } })}
              />
              <span className="person-main">
                <input
                  key={c.name}
                  className="plain-input row-title"
                  defaultValue={c.name}
                  aria-label="Calendar name"
                  onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && act({ path: `/api/calendars/${c.id}`, method: 'PATCH', body: { name: e.target.value.trim() } })}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                <span className="small faint">{c.link}</span>
              </span>
              <button
                className="btn ghost sm"
                onClick={() => confirm(`Disconnect ${c.name}?`) && act({ path: `/api/calendars/${c.id}`, method: 'DELETE' })}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="small muted">{note}</p>}
      {adding ? (
        <form
          className="cal-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim() || !url.trim() || busy) return;
            setBusy(true);
            setError('');
            try {
              const r = await act({ path: '/api/calendars', body: { name: name.trim(), url: url.trim(), color } });
              setNote(r.pending ? `${name.trim()} is connected. Google is busy right now, so its events will show up in a few minutes.` : '');
              setName('');
              setUrl('');
              setColor(nextColor(color));
              setAdding(false);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="field-row">
            <input className="input" style={{ flex: '1 1 160px' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like Family" aria-label="Calendar name" />
            <div className="swatches" role="radiogroup" aria-label="Color">
              {CAL_COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} className={`swatch sm${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
          </div>
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Secret address in iCal format" aria-label="Calendar link" autoComplete="off" />
          <p className="small faint">
            In Google Calendar on a computer: Settings, pick the calendar, Integrate calendar, then copy the secret address in iCal format.
          </p>
          {error && <p className="small" style={{ color: 'var(--danger)' }}>{error}</p>}
          <div className="field-row">
            <button className="btn primary" type="submit" disabled={busy || !name.trim() || !url.trim()}>
              {busy ? 'Checking…' : 'Connect'}
            </button>
            <button className="btn ghost" type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}>
          <Icon name="plus" size={15} /> Connect a calendar
        </button>
      )}
    </section>
  );
}
