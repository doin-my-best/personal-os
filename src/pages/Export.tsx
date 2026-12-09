import { Link } from 'react-router-dom';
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
          text="Everything, down to your settings, in one JSON file. Best for moving to another app."
          href={`${BASE}/api/export`}
          button="Download .json"
        />
      </div>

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
            {vault && <Link to="/settings/backup">Settings › Backup</Link>}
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
