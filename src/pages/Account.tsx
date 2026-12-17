import { startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';
import { api, BASE, clearOutbox, useApi } from '../api';
import { forgetDevice } from '../lib/cache';
import { Icon } from '../components/Icon';
import { useUI } from '../ui';

type Account = {
  email: string | null;
  isOwner: boolean;
  since?: string;
  passkeys: { id: string; label: string | null; createdAt: string }[];
};

const deviceName = (label: string | null) => {
  if (!label) return 'A device';
  if (/iphone|ipad|ios/i.test(label)) return 'iPhone or iPad';
  if (/mac/i.test(label)) return 'Mac';
  if (/win/i.test(label)) return 'Windows computer';
  if (/android|linux arm/i.test(label)) return 'Android';
  return label;
};

/** Settings → Account: your email, your passkeys, signing out, and leaving. */
export function AccountSection() {
  const ui = useUI();
  const { data, refetch } = useApi<Account>('/api/auth/account', ['account']);
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      ui.toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;

  return (
    <>
      <section className="section" id="email" style={{ gap: 10 }}>
        <h2 className="h2">Email</h2>
        {!editing ? (
          <div className="field-row">
            <span>{data.email ?? <span className="muted">No email yet. Add one so you can sign in with a code.</span>}</span>
            <button className="btn sm ghost" onClick={() => (setEditing(true), setEmail(data.email ?? ''))}>
              {data.email ? 'Change' : 'Add email'}
            </button>
          </div>
        ) : !sent ? (
          <form
            className="field-row"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api('/api/auth/account/email/start', { method: 'POST', body: { email } });
                setSent(true);
              });
            }}
          >
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email" />
            <button className="btn sm" type="submit" disabled={busy || !email.includes('@')}>
              Send a code
            </button>
            <button type="button" className="btn sm ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <form
            className="field-row"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api('/api/auth/account/email/verify', { method: 'POST', body: { email, code } });
                setEditing(false);
                setSent(false);
                setCode('');
                ui.toast('Email saved');
                await refetch();
              });
            }}
          >
            <input className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" aria-label="Code from the email" />
            <button className="btn sm" type="submit" disabled={busy || code.length !== 6}>
              Confirm
            </button>
            <span className="small muted">Sent to {email}</span>
          </form>
        )}
      </section>

      <section className="section" id="passkeys" style={{ gap: 10 }}>
        <h2 className="h2">Passkeys</h2>
        <p className="muted small">Sign in with Face ID, Touch ID, or your device’s lock. Add one on each device you use.</p>
        {data.passkeys.length > 0 && (
          <ul className="settings-list">
            {data.passkeys.map((p) => (
              <li key={p.id} className="row" style={{ justifyContent: 'space-between' }}>
                <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <Icon name="key" size={16} />
                  <span>
                    {deviceName(p.label)}
                    <span className="small muted"> · added {new Date(p.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                  </span>
                </span>
                <button
                  className="btn sm ghost"
                  aria-label="Remove this passkey"
                  onClick={() =>
                    void run(async () => {
                      if (data.passkeys.length === 1 && !data.email) return ui.toast('Add an email first, so you still have a way in.');
                      if (!confirm('Remove this passkey? That device will sign in with an email code instead.')) return;
                      await api(`/api/auth/passkeys/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
                      await refetch();
                    })
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const opts = await api('/api/auth/register/options', { method: 'POST', body: {} });
                const response = await startRegistration({ optionsJSON: opts });
                await api('/api/auth/register/verify', { method: 'POST', body: { response, label: navigator.platform } });
                ui.toast('Passkey added');
                await refetch();
              })
            }
          >
            <Icon name="key" size={16} /> Add a passkey on this device
          </button>
        </div>
      </section>

      <section className="section" id="sign-out" style={{ gap: 10 }}>
        <h2 className="h2">Signing out</h2>
        <div className="field-row">
          <button
            className="btn ghost"
            onClick={async () => {
              await api('/api/auth/logout', { method: 'POST' });
              clearOutbox();
              forgetDevice();
              location.href = `${BASE}/`;
            }}
          >
            Sign out
          </button>
          <button
            className="btn ghost"
            onClick={() =>
              void run(async () => {
                await api('/api/auth/sign-out-others', { method: 'POST' });
                ui.toast('Your other devices are signed out');
              })
            }
          >
            Sign out other devices
          </button>
        </div>
      </section>

      {data.isOwner ? (
        <section className="section" id="delete-account" style={{ gap: 6 }}>
          <h2 className="h2">Delete account</h2>
          <p className="muted small">This is the owner’s account, which the whole app runs on, so it can’t be deleted from here. Everyone else sees a Delete account button in this spot.</p>
        </section>
      ) : (
        <DeleteAccount email={data.email} />
      )}
    </>
  );
}

function DeleteAccount({ email }: { email: string | null }) {
  const ui = useUI();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  return (
    <section className="section" id="delete-account" style={{ gap: 10 }}>
      <h2 className="h2">Delete account</h2>
      {!open ? (
        <>
          <p className="muted small">
            Removes your account and everything in it, for good, right away. A Doin’ More subscription is canceled with it, so you won’t be charged again. You may
            want to download an export first.
          </p>
          <div className="field-row">
            <a className="btn ghost" href={`${BASE}/export`}>
              <Icon name="download" size={16} /> Export first
            </a>
            <button className="btn ghost danger" onClick={() => setOpen(true)}>
              Delete my account
            </button>
          </div>
        </>
      ) : (
        <form
          className="field"
          style={{ gap: 10 }}
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api('/api/auth/account/delete', { method: 'POST', body: { confirm: typed } });
              clearOutbox();
              forgetDevice();
              location.href = '/';
            } catch (err) {
              ui.toast((err as Error).message);
            }
          }}
        >
          <span className="small">Type {email} to confirm. This can’t be undone.</span>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label="Your email, to confirm" />
          <div className="field-row">
            <button className="btn danger" type="submit" disabled={typed.trim().toLowerCase() !== (email ?? '').toLowerCase()}>
              Delete everything
            </button>
            <button type="button" className="btn ghost" onClick={() => (setOpen(false), setTyped(''))}>
              Keep my account
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
