import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { type Settings, type TodaySlot, todayLayout } from '../../settings';
import { type Place, searchPlaces } from '../../lib/weather';


import { SizePicker } from '../Settings';

/** Weather: where, which units, and how much of it Today shows. */
export function WeatherSection({ data, set }: { data: Settings; set: (body: Partial<Settings>) => unknown }) {
  const layout = todayLayout(data.todayModules);
  const slot = layout.find((m) => m.id === 'weather')!;
  const save = (next: Partial<TodaySlot>) => set({ todayModules: layout.map((m) => (m.id === 'weather' ? { ...m, ...next } : m)) });
  return (
    <>
      <section className="section" id="location" style={{ gap: 10 }}>
        <h2 className="h2">Location</h2>
        <LocationPicker value={data.weatherLocation} onPick={(weatherLocation) => set({ weatherLocation })} />
      </section>

      <section className="section" id="units" style={{ gap: 12 }}>
        <h2 className="h2">Units</h2>
        <div className="unit-rows">
          <span className="small muted">Temperature</span>
          <div className="seg" role="group" aria-label="Temperature unit">
            {(['F', 'C'] as const).map((u) => (
              <button key={u} className={(data.weatherUnit ?? 'F') === u ? 'on' : ''} onClick={() => set({ weatherUnit: u })}>
                °{u}
              </button>
            ))}
          </div>
          <span className="small muted">Wind</span>
          <div className="seg" role="group" aria-label="Wind speed unit">
            {(['mph', 'kmh'] as const).map((u) => (
              <button key={u} className={(data.windUnit ?? 'mph') === u ? 'on' : ''} onClick={() => set({ windUnit: u })}>
                {u === 'kmh' ? 'km/h' : 'mph'}
              </button>
            ))}
          </div>
        </div>
        <p className="small faint" style={{ margin: 0 }}>
          Times are 12 or 24 hour, set in Date & Time.
        </p>
      </section>

      <section className="section" id="weather-today" style={{ gap: 10 }}>
        <h2 className="h2">On Today</h2>
        <div className="row module-row" style={{ borderBottom: 0, paddingLeft: 0 }}>
          <button
            type="button"
            role="switch"
            aria-checked={slot.on}
            aria-label="Show weather on Today"
            className={`switch${slot.on ? ' on' : ''}`}
            onClick={() => save({ on: !slot.on })}
          >
            <span />
          </button>
          <span className={`row-title${slot.on ? '' : ' faint'}`}>Show weather</span>
          <SizePicker label="Weather" value={slot.size ?? '1x'} disabled={!slot.on} onPick={(size) => save({ size })} />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          1x is a short line with now, high, and low. 2x adds the next eight hours. Tap it on Today for the full forecast.
        </p>
      </section>

      <a className="small faint" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Weather data by Open-Meteo.com
      </a>
    </>
  );
}

/** Pick the weather location: search a town or ZIP code, or use where you are now. */
export function LocationPicker({ value, onPick }: { value: Place | null; onPick: (p: Place | null) => unknown }) {
  const [editing, setEditing] = useState(!value);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<(Place & { detail: string })[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => setEditing(!value), [value]);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      void searchPlaces(q).then((r) => {
        if (!live) return;
        setResults(r);
        setNote(r.length ? '' : 'No places found. Try a town or ZIP code.');
      });
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);
  const pick = (p: Place | null) => {
    void onPick(p);
    setQ('');
    setResults([]);
    setNote('');
    setEditing(false);
  };

  if (value && !editing) {
    return (
      <div className="field-row" style={{ alignItems: 'center' }}>
        <Icon name="pin" size={16} className="faint" />
        <span>{value.name}</span>
        <button className="btn ghost sm" onClick={() => setEditing(true)}>
          Change
        </button>
        <button className="btn ghost sm" onClick={() => pick(null)}>
          Remove
        </button>
      </div>
    );
  }
  return (
    <div className="location-picker">
      <div className="field-row">
        <input
          className="input"
          style={{ flex: '1 1 220px' }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Town or ZIP code"
          aria-label="Weather location"
          autoComplete="off"
        />
        {'geolocation' in navigator && (
          <button
            className="btn"
            onClick={() => {
              setNote('Finding you…');
              navigator.geolocation.getCurrentPosition(
                (pos) => pick({ name: 'Current location', lat: pos.coords.latitude, lon: pos.coords.longitude }),
                () => setNote('Location access is off for this app'),
                { timeout: 10_000 },
              );
            }}
          >
            <Icon name="pin" size={15} /> Use my location
          </button>
        )}
        {value && (
          <button className="btn ghost" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </div>
      {results.length > 0 && (
        <ul className="rows">
          {results.map((r) => (
            <li key={`${r.lat},${r.lon}`}>
              <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => pick({ name: r.name, lat: r.lat, lon: r.lon })}>
                <span className="row-title">{r.name}</span>
                {r.detail && <span className="small muted">{r.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="small muted">{note}</p>}
    </div>
  );
}
