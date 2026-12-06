import { Link } from 'react-router-dom';
import './more-tiles.css';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';

/* Export: a placeholder for now. Downloads of notes, tasks, and the rest come later. */
export function ExportPage() {
  return (
    <div className="page narrow">
      <PageHeader title="Export" back={{ to: '/more', label: 'More' }} />
      <section className="section panel export-soon">
        <Icon name="download" size={28} className="export-icon" />
        <h2 className="h2">Export is on the way</h2>
        <p className="muted">
          Soon you'll be able to download your notes, tasks, events, people, and the rest as plain files you can keep, move, or open anywhere. Your stuff is yours.
        </p>
        <p className="small muted">
          In the meantime, <Link to="/settings/backup">Backup</Link> can keep a markdown copy of everything in a GitHub repository.
        </p>
      </section>
    </div>
  );
}
