import { useEffect, useState } from 'react';
import { api, useApi } from '../../api';
import { useRecapSettings } from '../../features/recap';


/**
 * Notifications: turn them on for this device, send a test, and choose what comes through. What you choose is kept
 * on the server, since that's what sends them; whether this device gets them is up to this device.
 */
type PushInfo = {
  publicKey: string;
  devices: { endpoint: string; device: string; added: string }[];
  prefs: {
    events: number | null;
    tasks: boolean;
    daybreak: string | null;
    recap: boolean;
    quiet: boolean;
    quietFrom: string;
    quietTo: string;
  };
};
const keyBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

import { deviceName } from './PrefsSettings';

export function NotificationsSection() {
  const { data, refetch } = useApi<PushInfo>('/api/push', ['push']);
  const [mine, setMine] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const perm = supported ? Notification.permission : 'default';

  useEffect(() => {
    if (!supported) return setMine(null);
    void navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setMine(s?.endpoint ?? null));
  }, [supported]);
  const on = !!mine && !!data?.devices.some((d) => d.endpoint === mine);

  const turnOn = async () => {
    if (!data) return;
    setBusy(true);
    setNote(null);
    try {
      const p = await Notification.requestPermission();
      if (p !== 'granted') {
        setNote('Notifications weren’t allowed. You can change that in your phone’s Settings › Notifications.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.publicKey) }));
      await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } });
      setMine(sub.endpoint);
      await refetch();
    } catch {
      setNote('That didn’t work. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    setBusy(true);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } });
      await sub.unsubscribe().catch(() => {});
    }
    setMine(null);
    await refetch();
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    const r = await api<{ sent: number }>('/api/push/test', { method: 'POST' }).catch(() => ({ sent: 0 }));
    setNote(r.sent ? 'Sent. It should appear in a few seconds.' : 'Nothing was sent. Try turning notifications off and on again here.');
    setBusy(false);
  };
  const setP = async (patch: Partial<PushInfo['prefs']>) => {
    await api('/api/push/prefs', { method: 'PATCH', body: patch });
    await refetch();
  };
  const p = data?.prefs;
  const { data: recapSet } = useRecapSettings();
  const rh = recapSet?.recapHour ?? 18;
  const recapWhen = `${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][recapSet?.recapDay ?? 0]} at ${rh === 0 ? 'midnight' : rh === 12 ? 'noon' : `${rh % 12} ${rh < 12 ? 'AM' : 'PM'}`}`;

  return (
    <>
      <p className="rough-lead">Reminders and nudges, when you want them.</p>
      <section className="section" id="push">
        <h2 className="h2">This device</h2>
        <div className="push-status">
          {!supported ? (
            isIOS() && !standalone() ? (
              <p>
                <b>Add the app to your Home Screen first.</b> In Safari, tap Share, then Add to Home Screen, then open Doin’ My Best from there and come back here.
              </p>
            ) : (
              <p>This browser can’t show notifications.</p>
            )
          ) : perm === 'denied' ? (
            <p>Notifications are turned off for this app. You can turn them back on in your device’s settings.</p>
          ) : on ? (
            <>
              <p>
                <b>On for this device.</b>
              </p>
              <div className="push-actions">
                <button type="button" className="btn sm" disabled={busy} onClick={test}>
                  Send a test
                </button>
                <button type="button" className="btn ghost sm" disabled={busy} onClick={turnOff}>
                  Turn off here
                </button>
              </div>
            </>
          ) : (
            <>
              <p>Get reminders on {deviceName().split(',')[0]}.</p>
              <button type="button" className="btn primary" disabled={busy || mine === undefined || !data} onClick={turnOn}>
                Turn on notifications
              </button>
            </>
          )}
          {note && <p className="small muted push-note">{note}</p>}
        </div>
        {!!data?.devices.length && (
          <p className="small faint">
            On for: {data.devices.map((d) => d.device + (d.endpoint === mine ? ' (this one)' : '')).join(', ')}
          </p>
        )}
      </section>
      {p && (
        <>
          <section className="section" id="reminders">
            <h2 className="h2">Reminders</h2>
            <ul className="rows pref-rows" data-no-grow>
              <li className="pref-row stack">
                <span className="person-main">
                  <span className="row-title">Events</span>
                  <span className="small faint">A heads-up before things on your calendar.</span>
                </span>
                <div className="seg wrap" role="radiogroup" aria-label="Event reminders">
                  {(
                    [
                      [null, 'Off'],
                      [0, 'At start'],
                      [5, '5 min'],
                      [10, '10 min'],
                      [30, '30 min'],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={l} type="button" role="radio" aria-checked={p.events === v} className={p.events === v ? 'on' : ''} onClick={() => setP({ events: v })}>
                      {l}
                    </button>
                  ))}
                </div>
              </li>
              <PushSwitch label="Tasks with a time" note="When a task’s time comes." on={p.tasks} set={(v) => setP({ tasks: v })} />
            </ul>
          </section>
          <section className="section" id="nudges">
            <h2 className="h2">Nudges</h2>
            <ul className="rows pref-rows" data-no-grow>
              <PushSwitch label="Daybreak" note="A morning nudge to plan your day." on={!!p.daybreak} set={(v) => setP({ daybreak: v ? '08:00' : null })}>
                {p.daybreak && <input type="time" className="input push-time" value={p.daybreak} onChange={(e) => e.target.value && setP({ daybreak: e.target.value })} aria-label="Daybreak time" />}
              </PushSwitch>
              <PushSwitch label="Recap" note={`${recapWhen}, when your week in review is ready.`} on={p.recap} set={(v) => setP({ recap: v })} />
              <PushSwitch label="Quiet hours" note="Nothing comes through in this window." on={p.quiet} set={(v) => setP({ quiet: v })}>
                {p.quiet && (
                  <span className="push-range">
                    <input type="time" className="input push-time" value={p.quietFrom} onChange={(e) => e.target.value && setP({ quietFrom: e.target.value })} aria-label="Quiet from" />
                    <span className="small faint">to</span>
                    <input type="time" className="input push-time" value={p.quietTo} onChange={(e) => e.target.value && setP({ quietTo: e.target.value })} aria-label="Quiet until" />
                  </span>
                )}
              </PushSwitch>
            </ul>
          </section>
        </>
      )}
    </>
  );
}

export function PushSwitch({ label, note, on, set, children }: { label: string; note: string; on: boolean; set: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <li className="pref-row wrap-row">
      <span className="person-main">
        <span className="row-title">{label}</span>
        <span className="small faint">{note}</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => set(!on)}>
        <span />
      </button>
      {children && <div className="push-extra">{children}</div>}
    </li>
  );
}
