/**
 * The Collection: everything you can earn, as a showcase. Nothing is chosen here; each section links to the one
 * place it's set (Settings, or Breather), so there's never a second place to change a look.
 */
import { type CSSProperties, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api, queryClient } from '../../api';
import { Icon, type IconName } from '../../components/Icon';
import { PageHeader } from '../../components/PageHeader';
import { useSettings } from '../../settings';
import { COLLECTION_KEY, type CollectionItem, type Section, accentId, lineId, useCollection } from './useUnlocked';
import './collection.css';

/** Where each kind of look is set. Badges and surprises are just yours to keep. */
export const SECTIONS: { id: Section; label: string; to?: string; where?: string }[] = [
  { id: 'line', label: 'Day lines', to: '/settings/appearance#timeline', where: 'Change in Settings' },
  { id: 'theme', label: 'Themes', to: '/settings/appearance#themes', where: 'Change in Settings' },
  { id: 'accent', label: 'Colors', to: '/settings/appearance#colors', where: 'Change in Settings' },
  { id: 'dot', label: 'Dots', to: '/settings/appearance#dots', where: 'Change in Settings' },
  { id: 'finish', label: 'Finish moments', to: '/settings/appearance#finish', where: 'Change in Settings' },
  { id: 'play', label: 'Breather', to: '/breather', where: 'Open Breather' },
  { id: 'recap', label: 'Recap looks', to: '/settings/appearance#recap', where: 'Change in Settings' },
  { id: 'badge', label: 'Badges' },
  { id: 'surprise', label: 'Surprises' },
  { id: 'icon', label: 'App icons', to: '/settings/appearance#icons', where: 'Change in Settings' },
];

/** Small preview palettes for themes: page, accent, and text. */
const THEME_SWATCH: Record<string, [string, string, string]> = {
  paper: ['#F7F6F3', '#1F6F68', '#2C2C2A'],
  night: ['#16181D', '#8FB3FF', '#E8E6E1'],
  sage: ['#EEF2EA', '#4F7A5A', '#24302A'],
  dusk: ['#2A2440', '#ED93B1', '#FAC775'],
  sunrise: ['#FFF4E8', '#E0703A', '#3A2A20'],
  ocean: ['#EAF3F7', '#1F6F9A', '#14303F'],
  moss: ['#EDEFE4', '#5D6B2F', '#2B2F1E'],
  mono: ['#FFFFFF', '#111111', '#6B6B6B'],
};

const DOT_ICON: Record<string, IconName> = { star: 'star', sun: 'sun', heart: 'heart', plane: 'plane' };
const FINISH_ICON: Record<string, IconName> = { pop: 'check', confetti: 'sparkle', ripple: 'droplet', bloom: 'leaf' };

const short = (id: string) => id.slice(id.indexOf(':') + 1);

/** A little picture of the item. */
export function Preview({ item }: { item: CollectionItem }) {
  const k = short(item.id);
  if (item.surprise && !item.unlocked) return <Icon name="gift" size={20} />;
  switch (item.section) {
    case 'line':
      return (
        <span className="coll-line" data-style={k}>
          <i />
          <b />
        </span>
      );
    case 'theme': {
      const sw = THEME_SWATCH[k] ?? THEME_SWATCH.paper;
      return (
        <span className="coll-swatches">
          {sw.map((c, i) => (
            <span key={i} style={{ background: c }} />
          ))}
        </span>
      );
    }
    case 'accent':
      return k === 'custom' ? (
        <span className="coll-color custom" />
      ) : (
        <span className="coll-color" style={{ background: k }} />
      );
    case 'dot':
      return k === 'classic' ? <span className="coll-dot" /> : <Icon name={DOT_ICON[k] ?? 'star'} size={18} />;
    case 'finish':
      return <Icon name={FINISH_ICON[k] ?? 'check'} size={18} />;
    case 'play':
      return <Icon name="leaf" size={18} />;
    case 'recap':
      return <Icon name="sparkle" size={18} />;
    case 'icon':
      return <span className="coll-appicon" data-icon={k} />;
    case 'surprise':
      return <Icon name="gift" size={18} />;
    default:
      return null;
  }
}

function Tile({ item, inUse }: { item: CollectionItem; inUse: boolean }) {
  const locked = !item.unlocked;
  const pct = item.progress ? Math.round((100 * item.progress.current) / item.progress.target) : 0;
  return (
    <li className={`coll-tile${locked ? ' locked' : ''}${item.placeholder ? ' later' : ''}`}>
      <span className="coll-top">
        <span className="coll-preview" aria-hidden="true">
          <Preview item={item} />
        </span>
        {inUse ? (
          <span className="coll-pill">In use</span>
        ) : item.fresh ? (
          <span className="coll-pill new">New</span>
        ) : locked ? (
          <Icon name="lock" size={14} className="faint" />
        ) : null}
      </span>
      <span className="coll-name">{item.name}</span>
      {locked && <span className="coll-hint">{item.hint}</span>}
      {locked && item.progress && (
        <span
          className="coll-bar"
          role="progressbar"
          aria-label={`${item.progress.current} of ${item.progress.target}`}
          aria-valuenow={item.progress.current}
          aria-valuemax={item.progress.target}
        >
          <i style={{ width: `${pct}%` }} />
        </span>
      )}
      {!locked && (item.section === 'badge' || item.section === 'surprise') && item.unlockedAt && (
        <span className="coll-hint">{new Date(item.unlockedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
      )}
    </li>
  );
}

function Badge({ item }: { item: CollectionItem }) {
  const k = short(item.id);
  const label = k.startsWith('tasks-') ? k.slice(6).replace('1000', '1k') : k.startsWith('streak-') ? `${k.slice(7)}d` : null;
  const icon: IconName = k === 'catchup-clear' ? 'check' : k === 'welcome-back' ? 'smile' : k === 'five-of-seven' ? 'calendar' : 'flame';
  const pct = item.progress ? Math.round((100 * item.progress.current) / item.progress.target) : 0;
  return (
    <li className={`coll-badge${item.unlocked ? '' : ' locked'}`} title={item.unlocked ? item.name : item.hint}>
      <span className="coll-medal" style={{ '--p': `${pct}%` } as CSSProperties} aria-hidden="true">
        {item.unlocked ? label ? <b>{label}</b> : <Icon name={icon} size={18} /> : <Icon name="lock" size={14} />}
      </span>
      <span className="coll-name">{item.name}</span>
      {!item.unlocked && <span className="coll-hint">{item.progress && item.progress.current > 0 ? `${item.progress.current} of ${item.progress.target}` : item.hint}</span>}
    </li>
  );
}

export function CollectionPage() {
  const { data } = useCollection();
  const { data: settings } = useSettings();
  const s = (settings ?? {}) as Record<string, string | undefined>;
  const inUse = new Set([
    lineId(s.timelineStyle ?? 'comet'),
    `theme:${s.themePreset ?? 'paper'}`,
    accentId(s.accent ?? '#1F6F68'),
    `dot:${s.dotStyle ?? 'classic'}`,
    `finish:${s.finishStyle ?? 'pop'}`,
    `recap:${s.recapLook ?? 'classic'}`,
    'icon:classic',
  ]);
  const accentKnown = data?.items.some((i) => i.id === accentId(s.accent ?? '#1F6F68'));
  if (!accentKnown) inUse.add('accent:custom');

  // Seeing something new here counts as its moment, so it isn't celebrated again later.
  const fresh = data?.items.filter((i) => i.fresh).map((i) => i.id) ?? [];
  const freshKey = fresh.join(',');
  useEffect(() => {
    if (!freshKey) return;
    const t = window.setTimeout(() => {
      void api('/api/collection/seen', { method: 'POST', body: { ids: freshKey.split(',') } }).then(() =>
        queryClient.invalidateQueries({ queryKey: COLLECTION_KEY }),
      );
    }, 2500);
    return () => window.clearTimeout(t);
  }, [freshKey]);

  return (
    <div className="page narrow">
      <PageHeader title="Collection" />
      {data && (
        <p className="coll-intro">
          {data.found} of {data.total} found. Keep showing up and more will turn up.
        </p>
      )}
      {data &&
        SECTIONS.map((sec) => {
          const items = data.items.filter((i) => i.section === sec.id);
          if (!items.length) return null;
          const got = items.filter((i) => i.unlocked && !i.placeholder).length;
          const of = items.filter((i) => !i.placeholder).length;
          return (
            <section key={sec.id} className="coll-section" aria-labelledby={`coll-${sec.id}`}>
              <div className="coll-head">
                <h2 id={`coll-${sec.id}`} className="coll-title">
                  {sec.label} <span className="faint">{got} of {of}</span>
                </h2>
                {sec.to && (
                  <Link to={sec.to} className="coll-where">
                    {sec.where} <Icon name="chevron" size={12} />
                  </Link>
                )}
              </div>
              {sec.id === 'badge' ? (
                <ul className="coll-badges">
                  {items.map((i) => (
                    <Badge key={i.id} item={i} />
                  ))}
                </ul>
              ) : (
                <ul className="coll-grid">
                  {items.map((i) => (
                    <Tile key={i.id} item={i} inUse={i.unlocked && inUse.has(i.id) && sec.id !== 'play'} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
    </div>
  );
}
