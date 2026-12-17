import { useState } from 'react';
import { api, useApi } from '../../api';
import { Icon } from '../../components/Icon';
import { useUI } from '../../ui';
import type { IconName } from '../../components/Icon';


import { deviceName } from './PrefsSettings';

export type Device = { id: string; name: string; kind: 'phone' | 'tablet' | 'computer' | 'other'; signedIn: string; lastSeen: string; current: boolean };

/** “Just now,” “3 hours ago,” “Yesterday,” or a date. */
export function whenAgo(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.round(ms / 60_000);
  if (min < 15) return 'just now';
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d > 300 ? 'numeric' : undefined });
}

/** Every phone and computer signed in to this account, with a way to sign each one out. */
export function DevicesSection() {
  const { data, refetch } = useApi<{ devices: Device[] }>('/api/auth/devices', ['devices']);
  const ui = useUI();
  const [busy, setBusy] = useState<string | null>(null);
  const list = data?.devices ?? [];
  const others = list.filter((d) => !d.current);
  const icon = (k: Device['kind']): IconName => (k === 'phone' || k === 'tablet' ? 'phone' : 'laptop');
  const signOut = async (d: Device) => {
    setBusy(d.id);
    try {
      await api(`/api/auth/devices/${d.id}`, { method: 'DELETE' });
      ui.toast(`Signed out ${d.name}`);
      await refetch();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="section" style={{ gap: 12 }}>
      <p className="muted" style={{ margin: 0 }}>
        Every phone and computer signed in to your account. Don’t recognize one, or done with an old one? Sign it out here.
      </p>
      {!data ? null : !list.length ? (
        <p className="muted small">You’re on {deviceName()}. Signed-in devices show up here once you sign in with your email or a passkey.</p>
      ) : (
        <ul className="rows device-rows">
          {list.map((d) => (
            <li key={d.id} className="device-row">
              <span className="device-ic">
                <Icon name={icon(d.kind)} size={18} />
              </span>
              <span className="device-text">
                <b>{d.name}</b>
                <span className="small muted">
                  {d.current ? 'This device' : `Last used ${whenAgo(d.lastSeen)}`} · Signed in {whenAgo(d.signedIn) === 'just now' ? 'just now' : new Date(d.signedIn).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
              </span>
              {!d.current && (
                <button type="button" className="btn sm ghost" disabled={busy === d.id} onClick={() => void signOut(d)}>
                  {busy === d.id ? 'Signing out' : 'Sign out'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 1 && (
        <div>
          <button
            type="button"
            className="btn sm ghost"
            onClick={async () => {
              await api('/api/auth/sign-out-others', { method: 'POST' });
              ui.toast('Signed out everywhere else');
              await refetch();
            }}
          >
            Sign out all the others
          </button>
        </div>
      )}
    </section>
  );
}

/* ---------- Settings search ---------- */
