import { Link } from 'react-router-dom';
import './more-tiles.css';
import { BASE } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';

/** Export: one file with everything, yours to keep, move, or open anywhere. */
export function ExportPage() {
  return (
    <div className="page narrow">
      <PageHeader title="Export" back={{ to: '/more', label: 'More' }} />
      <section className="section panel export-soon">
        <Icon name="download" size={28} className="export-icon" />
        <h2 className="h2">Take your stuff with you</h2>
        <p className="muted">
          Download all your tasks, events, notes, people, habits, lists, and settings in one file. It’s yours to keep, back up, or bring somewhere else.
        </p>
        <div>
          <a className="btn primary" href={`${BASE}/api/export`} download>
            <Icon name="download" size={16} /> Download everything
          </a>
        </div>
        <p className="small muted">
          It’s a JSON file, which other apps and tools can read. Calendar links stay private and aren’t included. For a readable copy that stays up to date, try{' '}
          <Link to="/settings/backup">Backup</Link>.
        </p>
      </section>
    </div>
  );
}
