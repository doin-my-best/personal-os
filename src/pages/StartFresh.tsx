import { useState } from 'react';
import { BASE, api, clearOutbox } from '../api';
import { Icon } from '../components/Icon';
import { clearCache } from '../lib/cache';
import { useUI } from '../ui';
import './start-fresh.css';

const PHRASE = 'start fresh';

/** Everything this browser remembers for first paint (theme, fonts, the intro, the tour, and the rest). */
function forgetLocal() {
  clearOutbox();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('pos-')) localStorage.removeItem(k);
  } catch {}
  clearCache();
}

/**
 * Settings > Start fresh: clear every task, event, note, and the rest, and begin again like a brand-new
 * account. You stay signed in. Typing the phrase is the "are you sure", since there's no undo.
 */
export function StartFresh() {
  const ui = useUI();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = typed.trim().toLowerCase() === PHRASE;

  const go = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      // Drop any saves still waiting, so nothing from before can land after the reset.
      clearOutbox();
      await api('/api/reset', { method: 'POST', body: { confirm: PHRASE } });
      forgetLocal();
      location.href = `${BASE}/`;
    } catch (e) {
      setBusy(false);
      ui.toast((e as Error).message || 'That didn’t go through. Try again in a moment.');
    }
  };

  return (
    <div className="settings-sections">
      <section className="section" style={{ gap: 12 }}>
        <h2 className="h2">Begin again</h2>
        <p className="muted">
          This clears all your tasks, events, notes, people, habits, areas, groceries, hobbies, settings, achievements, and messages, then sets the app up
          like the very first day. You’ll stay signed in.
        </p>
        <p className="muted">There’s no undo, so grab a copy of your stuff first if you might want it later.</p>
        <div>
          <a className="btn" href={`${BASE}/api/export`} download>
            <Icon name="download" size={16} /> Download your stuff first
          </a>
        </div>
      </section>

      <section className="section" style={{ gap: 10 }}>
        <label className="small muted" htmlFor="fresh-confirm">
          Type <b>{PHRASE}</b> to confirm
        </label>
        <input
          id="fresh-confirm"
          className="input"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void go()}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={PHRASE}
        />
        <div>
          <button type="button" className="btn danger fresh-go" disabled={!ready || busy} onClick={() => void go()}>
            {busy ? 'Clearing everything…' : 'Start fresh'}
          </button>
        </div>
      </section>
    </div>
  );
}
