import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { FEATURES, useFeatures } from '../features/registry';

/** Everything you've turned on, one tap away. The sidebar's single Features link lands here. */
export function FeaturesHub() {
  const feats = useFeatures();
  const on = FEATURES.filter((f) => feats.on(f.id));
  return (
    <div className="page narrow">
      <PageHeader title="Features" actions={<Link to="/settings/features" className="link-btn small muted">Manage features</Link>} />
      {on.length ? (
        <ul className="features-hub">
          {on.map((f) => (
            <li key={f.id}>
              <Link to={f.route} className="features-hub-card">
                <Icon name={f.icon} size={20} />
                <span className="features-hub-name">{f.name}</span>
                <span className="features-hub-short">{f.short}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">
          Nothing extra is on right now. <Link to="/settings/features">Turn on a feature</Link> when you want one.
        </p>
      )}
    </div>
  );
}
