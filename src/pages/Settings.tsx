import { startRegistration } from '@simplewebauthn/browser';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BASE, type Habit, api, useAct, useApi } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { IconPicker } from '../components/IconPicker';
import { NoteEditor } from '../components/OutlineEditor';
import { FONTS, type HeaderFont, type Settings, TODAY_MODULES, TODAY_WIDGETS, type TodaySlot, todayLayout, useIcons } from '../settings';
import { useMedia, useUI } from '../ui';
import type { IconName } from '../components/Icon';
import { type Place, searchPlaces } from '../lib/weather';
import type { ListT } from './Hobbies';
import { AreasSection } from './SettingsAreas';
import { RecapSettingsSection } from '../features/recap';

export const ACCENTS = ['#1F6F68', '#3E5FCB', '#B4532A', '#7A4FB5', '#2F7D32', '#1C1C1E'];

/** Settings is a short menu; each item is its own page (side by side on a wide screen). */
const SECTIONS: { id: string; label: string; icon: IconName; hint: string }[] = [
  { id: 'appearance', label: 'Appearance', icon: 'palette', hint: 'Accent color, light or dark, header font' },
  { id: 'today', label: 'Today', icon: 'today', hint: 'Sections, weather, daily note template' },
  { id: 'areas', label: 'Areas', icon: 'folder', hint: 'Colored labels for tasks and notes, up to 10' },
  { id: 'recap', label: 'Weekly recap', icon: 'sparkle', hint: 'When your week in review shows up' },
  { id: 'calendars', label: 'Calendars', icon: 'calendar', hint: 'Optional: connect Google or iCloud' },
  { id: 'lists', label: 'Lists and habits', icon: 'list', hint: 'List icons and habits' },
  { id: 'backup', label: 'Backup', icon: 'backup', hint: 'Markdown copy to GitHub' },
  { id: 'shortcut', label: 'iPhone Shortcut', icon: 'phone', hint: 'Capture from anywhere' },
  { id: 'signin', label: 'Sign-in', icon: 'lock', hint: 'Passkeys' },
];

export function SettingsPage() {
  const { section } = useParams();
  const wide = useMedia('(min-width: 1024px)');
  const current = SECTIONS.find((x) => x.id === section)?.id ?? (wide ? 'appearance' : null);
  if (!current) {
    return (
      <div className="page narrow">
        <PageHeader title="Settings" />
        <SettingsMenu current={null} />
      </div>
    );
  }
  const meta = SECTIONS.find((x) => x.id === current)!;
  return (
    <div className={wide ? 'page settings-split' : 'page narrow'}>
      {wide && (
        <aside className="settings-menu">
          <SettingsMenu current={current} />
        </aside>
      )}
      <div className="settings-body">
        {wide ? <PageHeader eyebrow="Settings" title={meta.label} /> : <PageHeader back={{ to: '/settings', label: 'Settings' }} title={meta.label} />}
        <SettingsSection id={current} />
      </div>
    </div>
  );
}

function SettingsMenu({ current }: { current: string | null }) {
  return (
    <ul className="rows settings-list">
      {SECTIONS.map((x) => (
        <li key={x.id}>
          <Link to={`/settings/${x.id}`} className={`row${current === x.id ? ' on' : ''}`}>
            <Icon name={x.icon} size={18} />
            <span className="person-main">
              <span className="row-title">{x.label}</span>
              <span className="small faint">{x.hint}</span>
            </span>
            <Icon name="chevron" size={14} className="faint" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SettingsSection({ id }: { id: string }) {
  const { data } = useApi<Settings>('/api/settings');
  const { data: habits } = useApi<Habit[]>('/api/habits');
  const { data: lists } = useApi<ListT[]>('/api/lists');
  const icons = useIcons();
  const act = useAct();
  const ui = useUI();
  const [newHabit, setNewHabit] = useState('');
  const [syncing, setSyncing] = useState(false);
  if (!data) return null;
  const set = (body: Partial<Settings>) => act({ path: '/api/settings', method: 'PATCH', body });
  const endpoint = `${location.origin}${BASE}/api/capture`;

  const show = (x: string) => id === x;

  return (
    <div className="settings-sections">
      {show('appearance') && (
      <>
      <section className="section" style={{ gap: 12 }}>
        <h2 className="h2">Accent and mode</h2>
        <div className="swatches" role="radiogroup" aria-label="Accent color">
          {ACCENTS.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={data.accent.toLowerCase() === c.toLowerCase()}
              aria-label={c}
              className={`swatch${data.accent.toLowerCase() === c.toLowerCase() ? ' on' : ''}`}
              style={{ background: c }}
              onClick={() => set({ accent: c })}
            />
          ))}
          <label className="swatch" style={{ background: 'conic-gradient(#e66, #ec6, #6c6, #6ce, #66e, #c6e, #e66)', position: 'relative' }}>
            <span className="sr-only">Custom color</span>
            <input type="color" value={data.accent} onChange={(e) => set({ accent: e.target.value })} style={{ position: 'absolute', inset: 0, opacity: 0 }} />
          </label>
        </div>
        <div className="seg" role="group" aria-label="Theme">
          {(['system', 'light', 'dark'] as const).map((t) => (
            <button key={t} className={data.theme === t ? 'on' : ''} onClick={() => set({ theme: t })}>
              {t === 'system' ? 'Match device' : t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </section>

      <section className="section" style={{ gap: 10 }}>
        <h2 className="h2">Header font</h2>
        <div className="font-cards" role="radiogroup" aria-label="Header font">
          {(Object.keys(FONTS) as HeaderFont[]).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={data.headerFont === k}
              className={`font-card${data.headerFont === k ? ' on' : ''}`}
              onClick={() => set({ headerFont: k })}
            >
              <span className="font-sample" style={{ fontFamily: FONTS[k].family, fontWeight: FONTS[k].title }}>
                Today
              </span>
              <span className="font-sample-sm" style={{ fontFamily: FONTS[k].family, fontWeight: FONTS[k].small }}>
                Waiting · Habits
              </span>
              <span className="small muted">{FONTS[k].label}</span>
            </button>
          ))}
        </div>
      </section>

      </>
      )}

      {show('today') && (
      <>
      <TodaySection saved={data.todayModules} onSave={(todayModules) => set({ todayModules })} />

      <section className="section" style={{ gap: 10 }}>
        <h2 className="h2">Daily note template</h2>
        <div className="editor-box">
          <NoteEditor value={data.dailyTemplate} onSave={(dailyTemplate) => set({ dailyTemplate })} foldKey="template:daily" placeholder="Professional" minHeight={70} />
        </div>
      </section>

      </>
      )}

      {show('calendars') && <CalendarsSection />}

      {show('recap') && <RecapSettingsSection />}

      {show('today') && (
      <>

      <section className="section" style={{ gap: 10 }}>
        <h2 className="h2">Weather</h2>
        <div className="seg" role="group" aria-label="Temperature unit" style={{ alignSelf: 'flex-start' }}>
          {(['F', 'C'] as const).map((u) => (
            <button key={u} className={(data.weatherUnit ?? 'F') === u ? 'on' : ''} onClick={() => set({ weatherUnit: u })}>
              °{u}
            </button>
          ))}
        </div>
        <LocationPicker value={data.weatherLocation} onPick={(weatherLocation) => set({ weatherLocation })} />
        <a className="small faint" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Weather data by Open-Meteo.com
        </a>
      </section>

      </>
      )}

      {show('areas') && <AreasSection />}

      {show('lists') && (
      <>
      <section className="section">
        <h2 className="h2">List icons</h2>
        <ul className="rows">
          {(lists ?? []).map((l) => (
            <li key={l.id} className="row">
              <IconPicker value={icons.list(l)} label={l.name} onPick={(n) => set({ listIcons: { ...data.listIcons, [l.id]: n } })} />
              <span className="row-title">{l.name}</span>
              <span className="small faint">{l.section === 'home' ? 'Home list' : 'Hobbies'}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <h2 className="h2">Habits</h2>
        <ul className="rows">
          {(habits ?? [])
            .filter((h) => !h.archived)
            .map((h) => (
              <li key={h.id} className="row" style={{ flexWrap: 'wrap' }}>
                <input
                  className="input bare"
                  style={{ flex: '1 1 140px' }}
                  defaultValue={h.name}
                  aria-label="Habit name"
                  onBlur={(e) => e.target.value.trim() && e.target.value !== h.name && act({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { name: e.target.value.trim() } })}
                />
                <div className="seg">
                  <button className={h.kind === 'check' ? 'on' : ''} onClick={() => act({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { kind: 'check', target: 1 } })}>
                    Yes or no
                  </button>
                  <button className={h.kind === 'count' ? 'on' : ''} onClick={() => act({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { kind: 'count', target: Math.max(2, h.target) } })}>
                    Count
                  </button>
                </div>
                {h.kind === 'count' && (
                  <label className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    Goal
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={100}
                      defaultValue={h.target}
                      style={{ width: 70, padding: '4px 8px' }}
                      onBlur={(e) => act({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { target: Number(e.target.value) || 1 } })}
                    />
                  </label>
                )}
                <button className="icon-btn" aria-label={`Hide ${h.name}`} onClick={() => act({ path: `/api/habits/${h.id}`, method: 'PATCH', body: { archived: true } })}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
        </ul>
        <form
          className="add-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newHabit.trim()) return;
            await act({ path: '/api/habits', body: { name: newHabit.trim(), sort: (habits ?? []).length } });
            setNewHabit('');
          }}
        >
          <Icon name="plus" size={18} />
          <input value={newHabit} onChange={(e) => setNewHabit(e.target.value)} placeholder="Add a habit" aria-label="Add a habit" />
        </form>
      </section>

      </>
      )}

      {show('backup') && (
      <section className="section" style={{ gap: 10 }}>
        <h2 className="h2">Markdown copy</h2>
        {data.vault.configured ? (
          <>
            <p className="muted">
              Copies to <b>{data.vault.repo}</b>
              {data.vault.lastSync ? ` · last synced ${new Date(data.vault.lastSync).toLocaleString()}` : ' · not synced yet'}
            </p>
            {data.vault.lastError && <p className="error">{data.vault.lastError}</p>}
            <div>
              <button
                className="btn"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const r = await api<{ changed: number }>('/api/vault/sync', { method: 'POST' });
                    ui.toast(r.changed ? `Synced ${r.changed} ${r.changed === 1 ? 'file' : 'files'}` : 'Already up to date');
                  } catch (e) {
                    ui.toast((e as Error).message);
                  } finally {
                    setSyncing(false);
                  }
                }}
              >
                <Icon name="sync" size={16} /> {syncing ? 'Syncing' : 'Sync now'}
              </button>
            </div>
          </>
        ) : (
          <p className="muted">Off. Add GITHUB_TOKEN and VAULT_REPO secrets on the server to turn it on.</p>
        )}
      </section>

      )}

      {show('shortcut') && (
      <section className="section" style={{ gap: 10 }}>
        <h2 className="h2">iPhone shortcut</h2>
        <p className="muted small">For a Share Sheet or Siri shortcut: POST JSON {'{"text": "…"}'} to this address with the key below as a Bearer token.</p>
        <div className="field">
          <span className="label">Address</span>
          <CopyField value={endpoint} />
        </div>
        <div className="field">
          <span className="label">Key</span>
          <CopyField value={data.captureToken} secret />
        </div>
        <div>
          <button
            className="btn sm ghost"
            onClick={async () => {
              if (!confirm('Make a new key? The old one stops working.')) return;
              await act({ path: '/api/settings/capture-token/rotate' });
            }}
          >
            New key
          </button>
        </div>
      </section>

      )}

      {show('signin') && (
      <section className="section" style={{ gap: 10 }}>
        <h2 className="h2">Sign-in</h2>
        <div className="field-row">
          <button
            className="btn"
            onClick={async () => {
              try {
                const opts = await api('/api/auth/register/options', { method: 'POST', body: {} });
                const response = await startRegistration({ optionsJSON: opts });
                await api('/api/auth/register/verify', { method: 'POST', body: { response, label: navigator.platform } });
                ui.toast('Passkey added');
              } catch (e) {
                ui.toast((e as Error).message);
              }
            }}
          >
            <Icon name="key" size={16} /> Add a passkey for another device
          </button>
          <button
            className="btn ghost"
            onClick={async () => {
              await api('/api/auth/logout', { method: 'POST' });
              location.href = `${BASE}/`;
            }}
          >
            Sign out
          </button>
        </div>
      </section>
      )}
    </div>
  );
}

function CopyField({ value, secret }: { value: string; secret?: boolean }) {
  const ui = useUI();
  const [show, setShow] = useState(!secret);
  return (
    <div className="field-row" style={{ flexWrap: 'nowrap' }}>
      <input className="input" readOnly value={show ? value : '•'.repeat(24)} onFocus={(e) => show && e.target.select()} style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13 }} />
      {secret && (
        <button className="btn sm ghost" onClick={() => setShow((s) => !s)}>
          {show ? 'Hide' : 'Show'}
        </button>
      )}
      <button
        className="btn sm"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          ui.toast('Copied');
        }}
      >
        Copy
      </button>
    </div>
  );
}

/** Turn Today's sections on or off and put them in order. */
function TodaySection({ saved, onSave }: { saved: Settings['todayModules']; onSave: (m: TodaySlot[]) => unknown }) {
  const [layout, setLayout] = useState(() => todayLayout(saved));
  useEffect(() => setLayout(todayLayout(saved)), [saved]);
  const save = (next: TodaySlot[]) => {
    setLayout(next);
    void onSave(next);
  };
  const move = (i: number, by: number) => {
    const next = [...layout];
    const [m] = next.splice(i, 1);
    next.splice(i + by, 0, m);
    save(next);
  };
  return (
    <section className="section">
      <h2 className="h2">Today</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Choose what shows on Today and in what order. Widgets bring in bits from around the app.
      </p>
      <ul className="rows">
        {layout.map((m, i) => {
          const label = TODAY_MODULES[m.id];
          return (
            <li key={m.id} className="row module-row">
              <button
                type="button"
                role="switch"
                aria-checked={m.on}
                aria-label={`Show ${label}`}
                className={`switch${m.on ? ' on' : ''}`}
                onClick={() => save(layout.map((x) => (x.id === m.id ? { ...x, on: !x.on } : x)))}
              >
                <span />
              </button>
              <span className={`row-title${m.on ? '' : ' faint'}`}>{label}</span>
              {TODAY_WIDGETS.includes(m.id) && <span className="small faint">Widget</span>}
              <button type="button" className="icon-btn" aria-label={`Move ${label} up`} style={{ visibility: i === 0 ? 'hidden' : undefined }} onClick={() => move(i, -1)}>
                <Icon name="chevron" size={16} className="up" />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Move ${label} down`}
                style={{ visibility: i === layout.length - 1 ? 'hidden' : undefined }}
                onClick={() => move(i, 1)}
              >
                <Icon name="chevron" size={16} className="rot" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Pick the weather location: search a town or ZIP code, or use where you are now. */
function LocationPicker({ value, onPick }: { value: Place | null; onPick: (p: Place | null) => unknown }) {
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

const CAL_COLORS = ['#3E5FCB', '#1F6F68', '#C2417A', '#B4532A', '#7A4FB5', '#2F7D32'];

type CalendarRow = { id: string; name: string; color: string; link: string };

/** Google calendars by their private iCal links. Read-only; the link is never shown again in full. */
function CalendarsSection() {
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
    <section className="section" style={{ gap: 10 }}>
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

