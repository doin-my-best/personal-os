import { Link, useSearchParams } from 'react-router-dom';
import { useAct } from '../api';
import { Icon } from '../components/Icon';
import { FEATURES, type Feature, type FeatureId, featureById, useFeatures } from '../features/registry';
import { TODAY_MODULES, type TodayModule } from '../settings';
import './features.css';

/*
 * Settings › Features: the optional parts of the app, each with its own page that says what it is, switches it on
 * or off, and lists what you get. While we pick a look, ?v= switches between layouts (a small strip at the top).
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

/** For review only: pick a layout. */
function VariantStrip({ options }: { options: { id: string; label: string }[] }) {
  const [params, setParams] = useSearchParams();
  const v = params.get('v') ?? options[0].id;
  return (
    <div className="feat-variants" role="group" aria-label="Layout, for review">
      <span className="small muted">Layout</span>
      {options.map((o) => (
        <button key={o.id} type="button" className={v === o.id ? 'on' : ''} onClick={() => setParams({ v: o.id }, { replace: true })}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const useVariant = (fallback: string) => useSearchParams()[0].get('v') ?? fallback;

/* ---------- The list ---------- */

export function FeaturesIndex() {
  const { on, set } = useToggle();
  const v = useVariant('a');
  const count = FEATURES.filter((f) => on(f.id)).length;
  return (
    <div className="feat">
      <VariantStrip
        options={[
          { id: 'a', label: 'List' },
          { id: 'b', label: 'Cards' },
        ]}
      />
      <p className="feat-lede">
        Today, Tasks, Calendar, and Notes are always here. Everything else is up to you. Turn a feature off and it’s gone from Today, the menus, and
        search until you want it back. Nothing you’ve saved goes anywhere.
      </p>
      <p className="small muted feat-count">
        {count} of {FEATURES.length} on
      </p>
      {v === 'b' ? (
        <div className="feat-cards">
          {FEATURES.map((f) => (
            <div key={f.id} className={`feat-card${on(f.id) ? '' : ' off'}`}>
              <Link to={`/settings/features/${f.id}`} className="feat-card-link" aria-label={`About ${f.name}`} />
              <div className="feat-card-top">
                <Icon name={f.icon} size={24} />
                <Switch on={on(f.id)} label={f.name} onChange={(x) => set(f.id, x)} />
              </div>
              <span className="feat-card-name">{f.name}</span>
              <span className="small muted">{f.short}</span>
            </div>
          ))}
        </div>
      ) : (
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
      )}
    </div>
  );
}

/* ---------- One feature ---------- */

const tileNames = (f: Feature) => f.tiles.map((t) => TODAY_MODULES[t as TodayModule]).filter(Boolean);

export function FeaturePage({ id }: { id: string }) {
  const f = featureById(id);
  const { on, set } = useToggle();
  const v = useVariant('a');
  if (!f) return <p className="muted">That feature isn’t here anymore.</p>;
  const isOn = on(f.id);
  const toggle = (x: boolean) => set(f.id, x);
  const tiles = tileNames(f);
  const open = isOn && (
    <Link to={f.route} className="btn feat-open">
      Open {f.name} <Icon name="arrowRight" size={15} />
    </Link>
  );
  const onToday = tiles.length > 0 && (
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
  );

  return (
    <div className={`feat feat-${v}`}>
      <VariantStrip
        options={[
          { id: 'a', label: 'Hero' },
          { id: 'b', label: 'Switch first' },
          { id: 'c', label: 'Story' },
        ]}
      />

      {v === 'a' && (
        <>
          <div className="feat-hero">
            <span className="feat-hero-icon">
              <Icon name={f.icon} size={34} stroke={1.6} />
            </span>
            <p className="feat-hero-blurb">{f.blurb}</p>
          </div>
          <div className="feat-switch-card">
            <span className="row-title">{isOn ? `${f.name} is on` : `${f.name} is off`}</span>
            <Switch on={isOn} label={f.name} onChange={toggle} />
          </div>
          <h2 className="feat-h">What you get</h2>
          <ul className="feat-perks">
            {f.perks.map((p) => (
              <li key={p.text}>
                <Icon name={p.icon} size={18} />
                <span>{p.text}</span>
              </li>
            ))}
          </ul>
          {onToday}
          {open}
        </>
      )}

      {v === 'b' && (
        <>
          <div className="feat-switch-card big">
            <Icon name={f.icon} size={24} />
            <span className="row-title">{f.name}</span>
            <Switch on={isOn} label={f.name} onChange={toggle} />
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
          {onToday}
          {open}
        </>
      )}

      {v === 'c' && (
        <>
          <p className="feat-story-lede">{f.blurb}</p>
          <ol className="feat-story">
            {f.perks.map((p) => (
              <li key={p.text}>
                <span className="feat-story-icon">
                  <Icon name={p.icon} size={17} />
                </span>
                <span>{p.text}</span>
              </li>
            ))}
          </ol>
          {onToday}
          <div className="feat-story-bar">
            <Icon name={f.icon} size={20} />
            <span className="row-title">{isOn ? `${f.name} is on` : `Turn on ${f.name}`}</span>
            {isOn && (
              <Link to={f.route} className="small feat-story-open">
                Open
              </Link>
            )}
            <Switch on={isOn} label={f.name} onChange={toggle} />
          </div>
        </>
      )}
    </div>
  );
}
