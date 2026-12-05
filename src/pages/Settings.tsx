import { startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';
import { AREAS, AREA_LABEL, type Habit, api, useAct, useApi } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { IconPicker } from '../components/IconPicker';
import { FONTS, type HeaderFont, type Settings, useIcons } from '../settings';
import { THEMES, THEME_IDS, accentFor, themeOf } from '../themes';
import { useUI } from '../ui';
import type { ListT } from './Hobbies';

export function SettingsPage() {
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
  const palette = themeOf(data.palette);
  const theme = THEMES[palette];
  const accent = accentFor(data);
  // Calm keeps the original accent setting; other themes keep their own.
  const setAccent = (c: string) => set(palette === 'calm' ? { accent: c } : { accents: { ...data.accents, [palette]: c } });
  const endpoint = `${location.origin}/api/capture`;

  return (
    <div className="page narrow">
      <PageHeader title="Settings" />

      <section className="section" style={{ gap: 12 }}>
        <h2 className="h2">Theme</h2>
        <div className="theme-cards" role="radiogroup" aria-label="Theme">
          {THEME_IDS.map((id) => {
            const th = THEMES[id];
            const acc = accentFor({ ...data, palette: id });
            return (
              <button
                key={id}
                role="radio"
                aria-checked={palette === id}
                className={`theme-card${palette === id ? ' on' : ''}`}
                onClick={() => set({ palette: id })}
              >
                <span
                  className="theme-preview"
                  style={
                    {
                      background: th.preview.bg,
                      border: `1px solid ${th.preview.line}`,
                      '--dot': th.preview.dot || acc,
                      '--rs': th.corners.rs,
                      '--rr': th.corners.rr,
                    } as React.CSSProperties
                  }
                >
                  <b style={{ color: acc }}>Today</b>
                  <i style={{ background: `linear-gradient(to right, ${acc} 70%, ${th.preview.line} 70%)` }} />
                  <span style={{ display: 'flex', gap: 6 }}>
                    {th.swatches.slice(0, 4).map((c) => (
                      <span key={c} style={{ width: 10, height: 10, background: c, borderRadius: `calc(50% * ${th.corners.rr})` }} />
                    ))}
                  </span>
                </span>
                <span className="small">{th.label}</span>
              </button>
            );
          })}
        </div>
        <div className="swatches" role="radiogroup" aria-label="Accent color">
          {theme.swatches.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={accent.toLowerCase() === c.toLowerCase()}
              aria-label={c}
              className={`swatch${accent.toLowerCase() === c.toLowerCase() ? ' on' : ''}`}
              style={{ background: c }}
              onClick={() => setAccent(c)}
            />
          ))}
          <label className="swatch" style={{ background: 'conic-gradient(#e66, #ec6, #6c6, #6ce, #66e, #c6e, #e66)', position: 'relative' }}>
            <span className="sr-only">Custom color</span>
            <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} style={{ position: 'absolute', inset: 0, opacity: 0 }} />
          </label>
        </div>
        {!theme.darkOnly && (
          <div className="seg" role="group" aria-label="Light or dark">
            {(['system', 'light', 'dark'] as const).map((t) => (
              <button key={t} className={data.theme === t ? 'on' : ''} onClick={() => set({ theme: t })}>
                {t === 'system' ? 'Match device' : t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        )}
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

      <section className="section">
        <h2 className="h2">Icons</h2>
        <ul className="rows">
          {AREAS.map((a) => (
            <li key={a} className="row">
              <IconPicker value={icons.area(a)} label={AREA_LABEL[a]} onPick={(n) => set({ areaIcons: { ...data.areaIcons, [a]: n } })} />
              <span className="row-title">{AREA_LABEL[a]}</span>
              <span className="small faint">Tasks</span>
            </li>
          ))}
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
              location.href = '/';
            }}
          >
            Sign out
          </button>
        </div>
      </section>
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
