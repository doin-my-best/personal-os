import { useState } from 'react';
import { addDays, parseDate, today } from '../../api';
import { type Settings } from '../../settings';


/** Just the city, like New York, or Indiana, Indianapolis for the zones that have a region in the middle. */
const zoneLabel = (tz: string) => (tz.includes('/') ? tz.split('/').slice(1) : [tz]).join(', ').replaceAll('_', ' ');
const nowIn = (tz: string) => {
  try {
    return new Date().toLocaleTimeString(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
};

export function DatesSection({ data, set }: { data: Settings; set: (b: Partial<Settings>) => Promise<unknown> }) {
  // A sample a couple of weeks out, so the choices show real dates rather than "Today".
  const sample = addDays(today(), 14);
  const ymd = sample.split('-').map(Number);
  const samples: Record<'short' | 'us' | 'eu' | 'iso', string> = {
    short: parseDate(sample).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    us: `${ymd[1]}/${ymd[2]}`,
    eu: `${ymd[2]}/${ymd[1]}`,
    iso: sample,
  };
  return (
    <section className="section">
      <div className="dates-pick" id="date-format">
        <h2 className="h2">Date format</h2>
        <div className="seg wrap" role="group" aria-label="Date format">
          {(['short', 'us', 'eu', 'iso'] as const).map((f) => (
            <button key={f} className={(data.dateFormat ?? 'short') === f ? 'on' : ''} onClick={() => set({ dateFormat: f })}>
              {samples[f]}
            </button>
          ))}
        </div>
        <span className="small faint">Nearby days still read Today, Tomorrow, or the day of the week. Page titles keep the month written out.</span>
      </div>
      <div className="dates-pick" id="clock">
        <h2 className="h2">Clock</h2>
        <div className="seg" role="group" aria-label="Clock">
          {(['12', '24'] as const).map((c) => (
            <button key={c} className={(data.clock ?? '12') === c ? 'on' : ''} onClick={() => set({ clock: c })}>
              {c === '12' ? '3:30 PM' : '15:30'}
            </button>
          ))}
        </div>
      </div>
      <TimeZonePick value={data.tz} onPick={(tz) => set({ tz })} />
    </section>
  );
}

/** Every zone this browser knows, for the picker. */
export const ALL_ZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');
  } catch {
    return [];
  }
})();

/** Time zone: when your day turns over, and when reminders and recaps arrive. Type to search, or use this device's. */
export function TimeZonePick({ value, onPick }: { value?: string; onPick: (tz: string) => void }) {
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const current = value || device;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? ALL_ZONES.filter((z) => words.every((w) => z.toLowerCase().replaceAll('_', ' ').includes(w))).slice(0, 8) : [];
  return (
    <div className="dates-pick" id="time-zone">
      <h2 className="h2">Time zone</h2>
      <div className="tz-now">
        <span>
          <b>{zoneLabel(current)}</b>
          <span className="small faint"> · {nowIn(current)}</span>
        </span>
        {!open && (
          <button className="btn sm ghost" onClick={() => setOpen(true)}>
            Change
          </button>
        )}
      </div>
      {current !== device && !open && (
        <button className="small tz-device" onClick={() => onPick(device)}>
          This device is in {zoneLabel(device)}. Use that instead?
        </button>
      )}
      {open && (
        <div className="tz-search">
          <input
            className="input"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search a city, like Chicago or London"
            aria-label="Search time zones"
          />
          {matches.length > 0 && (
            <ul className="tz-list" role="listbox" aria-label="Time zones">
              {matches.map((z) => (
                <li key={z}>
                  <button
                    role="option"
                    aria-selected={z === current}
                    onClick={() => {
                      onPick(z);
                      setOpen(false);
                      setQ('');
                    }}
                  >
                    <span>{zoneLabel(z)}</span>
                    <span className="small faint">{nowIn(z)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="field-row">
            <button
              className="btn sm"
              onClick={() => {
                onPick(device);
                setOpen(false);
                setQ('');
              }}
            >
              Use this device’s
            </button>
            <button className="btn sm ghost" onClick={() => (setOpen(false), setQ(''))}>
              Nevermind
            </button>
          </div>
        </div>
      )}
      <span className="small faint">Decides when your day turns over, and when reminders and your weekly recap arrive.</span>
    </div>
  );
}
