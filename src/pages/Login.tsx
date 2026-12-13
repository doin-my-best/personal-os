import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { BrandMark } from '../components/BrandMark';

type Step = 'start' | 'code' | 'passkey' | 'setup' | 'back';

/**
 * The way in. One path for everyone: a passkey if this device has one, otherwise your email and a
 * 6-digit code (a new address makes a new account). After a first sign-up, an offer to set up Face ID
 * so next time is one tap. The owner's setup code stays tucked away at the bottom.
 */
export function LoginPage({ onDone }: { registered: boolean; onDone: () => void }) {
  const signup = new URLSearchParams(location.search).has('new') || location.pathname.endsWith('/signup');
  const [step, setStep] = useState<Step>('start');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      const msg = (e as Error).message;
      setError(/abort|not allowed|cancel/i.test(msg) ? 'Cancelled. Try again when you’re ready.' : msg);
    } finally {
      setBusy(false);
    }
  };

  const passkey = () =>
    run(async () => {
      const opts = await api('/api/auth/login/options', { method: 'POST' });
      const response = await startAuthentication({ optionsJSON: opts });
      await api('/api/auth/login/verify', { method: 'POST', body: { response } });
      onDone();
    });

  const sendCode = () =>
    run(async () => {
      await api('/api/auth/email/start', { method: 'POST', body: { email } });
      setCode('');
      setStep('code');
      setNote(null);
    });

  const verify = (value = code) =>
    run(async () => {
      const r = (await api('/api/auth/email/verify', { method: 'POST', body: { email, code: value, tz: Intl.DateTimeFormat().resolvedOptions().timeZone } })) as { isNew: boolean };
      if (r.isNew && 'PublicKeyCredential' in window) setStep('passkey');
      // Signed up with an email that already had an account: say so, rather than quietly landing them in it.
      else if (!r.isNew && signup) setStep('back');
      else onDone();
    });

  const addPasskey = () =>
    run(async () => {
      const opts = await api('/api/auth/register/options', { method: 'POST', body: {} });
      const response = await startRegistration({ optionsJSON: opts });
      await api('/api/auth/register/verify', { method: 'POST', body: { response, label: navigator.platform } });
      onDone();
    });

  const setUp = () =>
    run(async () => {
      const opts = await api('/api/auth/register/options', { method: 'POST', body: { setupCode } });
      const response = await startRegistration({ optionsJSON: opts });
      await api('/api/auth/register/verify', { method: 'POST', body: { response, label: navigator.platform } });
      onDone();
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

        {step === 'start' && (
          <>
            <p className="muted" style={{ marginTop: -6 }}>
              {signup ? 'Let’s get you started. It’s free.' : 'Welcome back.'}
            </p>
            {!signup && (
              <>
                <button className="btn primary lg" style={{ width: '100%' }} onClick={passkey} disabled={busy}>
                  <Icon name="key" size={18} /> Sign in with passkey
                </button>
                <div className="login-or">
                  <span>or</span>
                </div>
              </>
            )}
            <form
              className="login-form"
              onSubmit={(e) => {
                e.preventDefault();
                void sendCode();
              }}
            >
              <input
                className="input"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                aria-label="Email"
              />
              <button className={`btn lg ${signup ? 'primary' : ''}`} type="submit" disabled={busy || !email.includes('@')}>
                <Icon name="mail" size={18} /> {signup ? 'Create my account' : 'Email me a code'}
              </button>
            </form>
            <p className="small muted">{signup ? 'We’ll send a 6-digit code to confirm it’s you.' : 'New here? Your email makes an account.'}</p>
            <p className="small faint login-legal">
              By continuing, you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and{' '}
              <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.
            </p>
          </>
        )}

        {step === 'code' && (
          <>
            <p className="muted" style={{ marginTop: -6 }}>
              We sent a code to <b>{email}</b>.
            </p>
            <form
              className="login-form"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <input
                className="input code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                value={code}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setCode(v);
                  if (v.length === 6) void verify(v);
                }}
                placeholder="123456"
                aria-label="6-digit code"
              />
              <button className="btn primary lg" type="submit" disabled={busy || code.length !== 6}>
                Continue
              </button>
            </form>
            <div className="login-links">
              <button
                className="small faint"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api('/api/auth/email/start', { method: 'POST', body: { email } });
                    setNote('A new code is on its way.');
                  })
                }
              >
                Send a new code
              </button>
              <button className="small faint" onClick={() => setStep('start')}>
                Use a different email
              </button>
            </div>
            {note && <p className="small muted">{note}</p>}
          </>
        )}

        {step === 'passkey' && (
          <>
            <p className="muted" style={{ marginTop: -6 }}>You’re in! One more thing, if you’d like.</p>
            <p className="small" style={{ textAlign: 'center' }}>
              Set up a passkey and next time you’ll sign in with Face ID, Touch ID, or your device’s lock. No codes needed.
            </p>
            <button className="btn primary lg" style={{ width: '100%' }} onClick={addPasskey} disabled={busy}>
              <Icon name="key" size={18} /> Set up a passkey
            </button>
            <button className="small faint" onClick={onDone}>
              Not now
            </button>
          </>
        )}

        {step === 'back' && (
          <>
            <p className="muted" style={{ marginTop: -6 }}>Welcome back!</p>
            <p className="small" style={{ textAlign: 'center' }}>
              You already had an account with <b>{email}</b>, so we signed you in to it. Everything’s right where you left it.
            </p>
            <button className="btn primary lg" style={{ width: '100%' }} onClick={onDone}>
              Take me in
            </button>
          </>
        )}

        {step === 'setup' && (
          <form
            className="login-form"
            onSubmit={(e) => {
              e.preventDefault();
              void setUp();
            }}
          >
            <input className="input" value={setupCode} onChange={(e) => setSetupCode(e.target.value)} placeholder="Setup code" aria-label="Setup code" autoComplete="off" />
            <button className="btn primary lg" type="submit" disabled={busy || !setupCode.trim()}>
              <Icon name="key" size={18} /> Set up a passkey
            </button>
            <button type="button" className="small faint" onClick={() => setStep('start')}>
              Back
            </button>
          </form>
        )}

        {error && <p className="error">{error}</p>}
      </div>
      {step === 'start' && (
        <div className="login-foot">
          {signup ? (
            <a className="small faint" href="./">
              Already have an account? Sign in
            </a>
          ) : (
            <button className="small faint" onClick={() => setStep('setup')}>
              Use setup code
            </button>
          )}
        </div>
      )}
    </div>
  );
}
