import './more-tiles.css';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';

/** About: who made this and why. A placeholder until Steven writes it. */
export function AboutPage() {
  return (
    <div className="page narrow">
      <PageHeader title="About" back={{ to: '/settings', label: 'Settings' }} />
      <section className="section panel export-soon">
        <Icon name="info" size={28} className="export-icon" />
        <h2 className="h2">The story behind Doin’ My Best</h2>
        <p className="muted">Who made this app, why, and what’s next for it. This page is coming soon.</p>
      </section>
    </div>
  );
}
