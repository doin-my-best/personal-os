import { Link } from 'react-router-dom';
import { useAct } from '../api';
import { Icon } from '../components/Icon';
import { FEATURES, type Feature, type FeatureId, featureById, useFeatures } from '../features/registry';
import { TODAY_MODULES, type TodayModule } from '../settings';
import './features.css';
import './more-tiles.css';

/*
 * Settings › Features: the optional parts of the app, each with its own page that says what it is, switches it on
 * or off, and lists what you get.
 */

function useToggle() {
  const { on, settings } = useFeatures();
  const act = useAct();
  return {
    on,
    set: (id: FeatureId, value: boolean) => act({ path: '/api/settings', method: 'PATCH', body: { features: { ...(settings?.features ?? {}), [id]: value } } }),
  };
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

/* ---------- The list ---------- */

export function FeaturesIndex() {
  const { on, set } = useToggle();
  const count = FEATURES.filter((f) => on(f.id)).length;
  return (
    <div className="feat">
      <p className="feat-lede">
        Today, Tasks, Calendar, and Notes are always here. Everything else is up to you. Turn a feature off and it’s gone from Today, the menus, and
        search until you want it back. Nothing you’ve saved goes anywhere.
      </p>
      <p className="small muted feat-count">
        {count} of {FEATURES.length} on
      </p>
      <ul className="rows feat-list">
        {FEATURES.map((f) => (
          <li key={f.id} className={on(f.id) ? '' : 'off'}>
            <div className="row">
              <Link to={`/settings/features/${f.id}`} className="feat-row-link">
                <Icon name={f.icon} size={20} />
                <span className="person-main">
                  <span className="row-title">{f.name}</span>
                  <span className="small muted">{f.short}</span>
                </span>
              </Link>
              <Switch on={on(f.id)} label={f.name} onChange={(x) => set(f.id, x)} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- One feature: the switch first, then what it is and what you get ---------- */

/** Where each feature's own options live, for the Settings button beside Open. */
const OPTIONS: Record<string, string> = {
  recap: '/settings/recap',
  weather: '/settings/weather',
  habits: '/settings/habits',
  hobbies: '/settings/lists',
  people: '/settings/people',
  daybreak: '/settings/notifications',
};

const tileNames = (f: Feature) => f.tiles.map((t) => TODAY_MODULES[t as TodayModule]).filter(Boolean);

export function FeaturePage({ id }: { id: string }) {
  const f = featureById(id);
  const { on, set } = useToggle();
  if (!f) return <p className="muted">That feature isn’t here anymore.</p>;
  const isOn = on(f.id);
  const tiles = tileNames(f);
  return (
    <div className="feat">
      <div className="feat-switch-card big">
        <Icon name={f.icon} size={24} />
        <span className="row-title">{f.name}</span>
        <Switch on={isOn} label={f.name} onChange={(x) => set(f.id, x)} />
      </div>
      <p className="small muted feat-foot">{f.blurb}</p>
      <h2 className="feat-h">What you get</h2>
      <div className="feat-grid">
        {f.perks.map((p) => (
          <div key={p.text} className={`feat-grid-tile${isOn ? '' : ' off'}`}>
            <Icon name={p.icon} size={20} />
            <span>{p.text}</span>
          </div>
        ))}
      </div>
      {tiles.length > 0 && (
        <div className="feat-today">
          <span className="small muted">{isOn ? 'Tiles for Today' : 'Tiles for Today, once it’s on'}</span>
          <span className="feat-chips">
            {tiles.map((t) => (
              <span key={t} className="feat-chip">
                {t}
              </span>
            ))}
          </span>
        </div>
      )}
      {isOn && (
        <div className="feat-actions">
          <Link to={f.route} className="btn feat-open">
            Open {f.name} <Icon name="arrowRight" size={15} />
          </Link>
          {OPTIONS[f.id] && (
            <Link to={OPTIONS[f.id]} className="btn ghost feat-open" data-grow>
              <Icon name="settings" size={15} /> Settings
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
