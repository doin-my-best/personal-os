import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { BrandMark } from '../components/BrandMark';

export function LoginPage({ registered, onDone }: { registered: boolean; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [useCode, setUseCode] = useState(!registered);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      const msg = (e as Error).message;
      setError(/abort|not allowed|cancel/i.test(msg) ? 'Cancelled. Try again when you’re ready.' : msg);
    } finally {
      setBusy(false);
    }
  };

  const signIn = () =>
    run(async () => {
      const opts = await api('/api/auth/login/options', { method: 'POST' });
      const response = await startAuthentication({ optionsJSON: opts });
      await api('/api/auth/login/verify', { method: 'POST', body: { response } });
    });

  const setUp = () =>
    run(async () => {
      const opts = await api('/api/auth/register/options', { method: 'POST', body: { setupCode: code } });
      const response = await startRegistration({ optionsJSON: opts });
      await api('/api/auth/register/verify', { method: 'POST', body: { response, label: navigator.platform } });
    });

  return (
    <div className="login">
      <div className="login-card">
        <span className="mark" style={{ width: 56, height: 56, borderRadius: 14 }}>
          <BrandMark size={36} />
        </span>
        <h1 className="title" style={{ fontSize: 26 }}>
          Doin’ My Best
        </h1>
        <p className="muted" style={{ marginTop: -6 }}>{registered ? 'Welcome back.' : 'Let’s get you set up.'}</p>
        {!useCode ? (
          <>
            <button className="btn primary lg" style={{ width: '100%' }} onClick={signIn} disabled={busy}>
              <Icon name="key" size={18} /> Sign in with passkey
            </button>
            <button className="small faint" onClick={() => setUseCode(true)}>
              Use setup code
            </button>
          </>
        ) : (
          <form
            style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}
            onSubmit={(e) => {
              e.preventDefault();
              void setUp();
            }}
          >
            <input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Setup code" aria-label="Setup code" autoComplete="off" />
            <button className="btn primary lg" type="submit" disabled={busy || !code.trim()}>
              <Icon name="key" size={18} /> Set up Face ID
            </button>
            {registered && (
              <button type="button" className="small faint" onClick={() => setUseCode(false)}>
                Back to sign in
              </button>
            )}
          </form>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
