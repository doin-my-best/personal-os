import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi } from '../api';
import { useUI } from '../ui';
import './export.css';
import { BASE } from '../api';
import { Icon, type IconName } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { useSettings } from '../settings';

/** "just now", "12 minutes ago", "3 hours ago", "yesterday", or a date. */
function since(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`;
  if (hours < 48) return 'yesterday';
  return `on ${new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

/**
 * Export: two ways to take everything with you. A readable copy (the markdown vault in a .zip) and a full
 * backup (one JSON file). Plain links with download, so they work in the iPhone home-screen app too.
 */
export function ExportPage() {
  const { data } = useSettings();
  const vault = data?.vault;
  return (
    <div className="page narrow">
      <PageHeader title="Export" back={{ to: '/settings', label: 'Settings' }} />
      <p className="muted export-lede">Your stuff is yours. Take a copy whenever you like.</p>

      <div className="export-choices">
        <Choice
          icon="book"
          title="Readable copy"
          text="Markdown files in a .zip, with links between your tasks, notes, people, and events. Opens in Obsidian or any text editor."
          href={`${BASE}/api/export/markdown`}
          button="Download .zip"
          primary
        />
        <Choice
          icon="box"
          title="Full backup"
          text="Everything, down to your settings, in one JSON file. Import brings it all back, here or in a new account."
          href={`${BASE}/api/export`}
          button="Download .json"
        />
      </div>

      <EmailBackup />
      <Import />

      <div className="export-foot">
        <p className="export-auto">
          <Icon name="backup" size={16} className="export-auto-icon" />
          <span>
            {!vault ? (
              'Checking on your automatic copy…'
            ) : !vault.configured ? (
              <>It can also keep a copy in GitHub for you, all on its own. </>
            ) : vault.lastError ? (
              <>Backup to GitHub hit a snag on its last try. </>
            ) : vault.lastSync ? (
              <>Backup to GitHub is on. Last copied {since(vault.lastSync)}. </>
            ) : (
              <>Backup to GitHub is on. The first copy is on its way. </>
            )}
            {vault && <Link to="/settings/backup">Settings › GitHub backup</Link>}
          </span>
        </p>
        <p className="small faint">Calendar links and sign-in details stay private in both.</p>
      </div>
    </div>
  );
}

function Choice(props: { icon: IconName; title: string; text: string; href: string; button: string; primary?: boolean }) {
  return (
    <section className="export-choice">
      <span className="export-badge" aria-hidden="true">
        <Icon name={props.icon} size={20} />
      </span>
      <h2 className="export-title">{props.title}</h2>
      <p className="muted">{props.text}</p>
      <a className={`btn${props.primary ? ' primary' : ''} export-btn`} href={props.href} download>
        <Icon name="download" size={16} /> {props.button}
      </a>
    </section>
  );
}

/** The free email backup: off, weekly, or monthly, with a button to send one now. */
function EmailBackup() {
  const { data, refetch } = useApi<{ every: 'off' | 'week' | 'month'; last: string | null; lastError?: string | null }>('/api/backup/email', ['backup-email']);
  const ui = useUI();
  const [sending, setSending] = useState(false);
  const set = async (every: 'off' | 'week' | 'month') => {
    await api('/api/backup/email', { method: 'PATCH', body: { every } }).catch((e) => ui.toast((e as Error).message));
    await refetch();
  };
  return (
    <section className="section export-more">
      <h2 className="h2">Email me a backup</h2>
      <p className="small muted">Free. Both files arrive as attachments in the inbox you sign in with, so a copy always lives somewhere else.</p>
      <div className="seg" role="group" aria-label="How often">
        {(
          [
            ['off', 'Off'],
            ['week', 'Weekly'],
            ['month', 'Monthly'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} className={data?.every === v ? 'on' : ''} onClick={() => void set(v)}>
            {l}
          </button>
        ))}
      </div>
      <p className="small faint">
        {data?.lastError ? `The last one didn’t send: ${data.lastError}` : data?.last ? `Last sent ${since(data.last)}.` : 'None sent yet.'}{' '}
        <button
          type="button"
          className="link-btn"
          disabled={sending}
          onClick={async () => {
            setSending(true);
            try {
              await api('/api/backup/email/now', { method: 'POST' });
              ui.toast('Sent. Check your inbox in a minute.');
              await refetch();
            } catch (e) {
              ui.toast((e as Error).message);
            } finally {
              setSending(false);
            }
          }}
        >
          {sending ? 'Sending…' : 'Send one now'}
        </button>
      </p>
    </section>
  );
}

/** Import: a full backup (.json) replaces everything here. It reads the file first and says what's in it. */
function Import() {
  const ui = useUI();
  const file = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ name: string; data: unknown; counts: string } | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="section export-more">
      <h2 className="h2">Import a backup</h2>
      <p className="small muted">Bring everything back from a full backup (.json). It replaces what’s here now, so download a fresh backup first if you might want it.</p>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        aria-label="Backup file"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const data = JSON.parse(await f.text()) as Record<string, unknown>;
            if (data.app !== 'Doin’ My Best') throw new Error('not ours');
            const n = (k: string) => (Array.isArray(data[k]) ? (data[k] as unknown[]).length : 0);
            setPicked({ name: f.name, data, counts: `${n('tasks')} tasks, ${n('notes')} notes, ${n('events')} events, ${n('people')} people, and ${n('habits')} habits` });
          } catch {
            ui.toast('That isn’t a Doin’ My Best backup. Use the .json from Export.');
          }
        }}
      />
      {!picked ? (
        <button type="button" className="btn" onClick={() => file.current?.click()}>
          <Icon name="download" size={16} /> Choose a backup file
        </button>
      ) : (
        <div className="import-confirm">
          <p className="small">
            <b>{picked.name}</b>: {picked.counts}.
          </p>
          <label className="small muted" htmlFor="import-typed">
            Type <b>replace</b> to swap what’s here for this backup.
          </label>
          <input id="import-typed" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          <div className="import-actions">
            <button type="button" className="btn ghost" onClick={() => (setPicked(null), setTyped(''))}>
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={typed.trim().toLowerCase() !== 'replace' || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api('/api/import', { method: 'POST', body: { confirm: typed, backup: picked.data } });
                  // Everything changed, so the app starts fresh with it.
                  window.location.assign(`${BASE}/`);
                } catch (e) {
                  ui.toast((e as Error).message);
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Bringing it in…' : 'Replace with this backup'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
