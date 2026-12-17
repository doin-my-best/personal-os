/**
 * The Collection: a trophy case of everything you can earn. Items are medallions, not settings: tapping one opens
 * its story (what it is, how you earned it or how to), and looks link to the one place they're set, so there's
 * never a second place to change anything.
 */
import { toBody } from '../../lib/toBody';
import { type CSSProperties, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, queryClient } from '../../api';
import { Icon, type IconName } from '../../components/Icon';
import { PageHeader } from '../../components/PageHeader';
import { useSettings } from '../../settings';
import { useDismiss } from '../../ui';
import { FIGURES, FigureCanvas, isFigure } from '../looks/figures';
import { PRESETS } from '../looks/themes';
import { STYLES } from '../timeline/registry';
import { LineThumb } from './LineThumb';
import { COLLECTION_KEY, type CollectionItem, type Section, accentId, lineId, useCollection } from './useUnlocked';
import './collection.css';

/**
 * Where each kind of look is set: the one place to change it. Badges and surprises are just yours to keep.
 * (One map, so the routes can follow Settings if it moves.)
 */
export const WHERE: Partial<Record<Section, { to: string; label: string }>> = {
  line: { to: '/settings/appearance/line', label: 'Use it in Settings' },
  dot: { to: '/settings/appearance/line', label: 'Use it in Settings' },
  theme: { to: '/settings/appearance/theme', label: 'Use it in Settings' },
  accent: { to: '/settings/appearance/theme', label: 'Use it in Settings' },
  finish: { to: '/settings/appearance/finish', label: 'Use it in Settings' },
  recap: { to: '/settings/appearance/recap', label: 'Use it in Settings' },
  icon: { to: '/settings/appearance/icon', label: 'Use it in Settings' },
  play: { to: '/breather', label: 'Play it in Breather' },
};

export const SECTIONS: { id: Section; label: string }[] = [
  { id: 'line', label: 'Day lines' },
  { id: 'theme', label: 'Themes' },
  { id: 'accent', label: 'Colors' },
  { id: 'dot', label: 'Dots' },
  { id: 'finish', label: 'Finish moments' },
  { id: 'play', label: 'Breather' },
  { id: 'recap', label: 'Recap looks' },
  { id: 'badge', label: 'Badges' },
  { id: 'surprise', label: 'Surprises' },
  { id: 'icon', label: 'App icons' },
];

const short = (id: string) => id.slice(id.indexOf(':') + 1);

/** Small preview palettes for themes (page, accent, and text), from the real presets' light tones. */
const THEME_SWATCH: Record<string, [string, string, string]> = Object.fromEntries(
  PRESETS.map((p) => [p.id, [p.light?.bg ?? '#F7F6F3', p.accent, p.light?.text ?? '#2C2C2A']]),
);

const DOT_ICON: Record<string, IconName> = { star: 'star', sun: 'sun', heart: 'heart', plane: 'arrowhead' };
const FINISH_ICON: Record<string, IconName> = { pop: 'check', confetti: 'sparkle', ripple: 'droplet', bloom: 'leaf' };
const PLAY_ICON: Record<string, IconName> = {
  bubbles: 'droplet',
  spinner: 'sun',
  switches: 'list',
  breathe: 'leaf',
  lights: 'star',
  ripples: 'droplet',
  tiles: 'list',
  sand: 'mountain',
  doodle: 'edit',
  sort: 'flag',
  popit: 'smile',
  rain: 'moon',
};
const SURPRISE_ICON: Record<string, IconName> = {
  'early-bird': 'sun',
  'night-owl': 'moon',
  'new-year': 'sparkle',
  'big-day': 'flame',
  'all-areas': 'star',
};
const BADGE_ICON: Record<string, IconName> = { 'catchup-clear': 'check', 'welcome-back': 'smile', 'five-of-seven': 'calendar' };

/** What each thing is, in a line. */
const PLAY_LINE: Record<string, string> = {
  bubbles: 'Bubble wrap to pop as long as you like.',
  spinner: 'A fidget spinner. Give it a flick.',
  switches: 'A row of satisfying switches.',
  breathe: 'A slow breathing guide: in, hold, and out.',
  lights: 'A puzzle: turn every light off.',
  ripples: 'Tap or drag the water and watch it settle.',
  tiles: 'A sliding puzzle: put 1 to 8 back in order.',
  sand: 'Rake slow lines in a little zen garden.',
  doodle: 'Draw anything in ink that fades away.',
  sort: 'Sort the colors, one to a tube.',
  popit: 'A pop-it to press, then flip over.',
  rain: 'Rain running down the glass.',
};
const DOT_LINE: Record<string, string> = {
  classic: 'The round dot that marks right now on your line.',
  star: 'A little star marks right now on your line.',
  sun: 'A tiny sun marks right now on your line.',
  heart: 'A heart marks right now on your line.',
  plane: 'An arrow points the way along your line.',
};
const FINISH_LINE: Record<string, string> = {
  pop: 'Checking something off fills it with a pop.',
  confetti: 'Checking something off throws a little confetti.',
  ripple: 'Checking something off sends out a ripple.',
  bloom: 'Checking something off blooms like a flower.',
};
const RECAP_LINE: Record<string, string> = {
  classic: 'Your recap in bold color with big numbers.',
  polaroid: 'Your recap as snapshots on a warm table.',
  neon: 'Your recap, lit up at night.',
};

function describe(item: CollectionItem) {
  const k = short(item.id);
  if (item.surprise && !item.unlocked) return 'Something hidden. Nobody knows what until it turns up.';
  switch (item.section) {
    case 'line':
      if (k === 'none') return 'A plain, quiet line with nothing extra.';
      return STYLES.find((s) => s.id === (k === 'paperPlane' ? 'plane' : k))?.blurb ?? 'A style for your day line.';
    case 'theme':
      return PRESETS.find((p) => p.id === k)?.blurb ?? 'A whole look for the app.';
    case 'accent':
      return k === 'custom' ? 'Pick any accent color you like.' : 'An accent color for buttons, checks, and your line.';
    case 'dot':
      return DOT_LINE[k] ?? FIGURES.find((f) => f.id === k)?.blurb ?? 'A new dot for your line.';
    case 'finish':
      return FINISH_LINE[k] ?? 'A new way to check things off.';
    case 'play':
      return PLAY_LINE[k] ?? 'A little something for Breather.';
    case 'recap':
      return RECAP_LINE[k] ?? 'A new look for your recap.';
    case 'badge':
      return 'A badge to keep, for showing up.';
    case 'surprise':
      return 'A surprise you found along the way.';
    case 'icon':
      return 'An app icon for your home screen.';
    default:
      return '';
  }
}

const GERUND: Record<string, string> = {
  Finish: 'finishing',
  Get: 'getting',
  Keep: 'keeping',
  Add: 'adding',
  Write: 'writing',
  Open: 'opening',
  Hit: 'hitting',
  Clear: 'clearing',
  Come: 'coming',
  Unlock: 'unlocking',
};

const when = (iso: string) => {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
};

/** How it was earned ("Earned Dec 6 for finishing 25 tasks"), or how to earn it ("Finish 50 tasks, 34 so far"). */
function story(item: CollectionItem) {
  if (item.placeholder) return item.hint;
  if (item.free) return 'Yours from the start.';
  if (!item.unlocked) {
    if (item.surprise) return 'A surprise. It finds you.';
    const p = item.progress;
    return p && p.current > 0 ? `${item.hint}, ${p.current} so far.` : `${item.hint}.`;
  }
  const date = item.unlockedAt ? when(item.unlockedAt) : null;
  if (item.surprise) return date ? `Found ${date}. ${item.hint}.` : `${item.hint}.`;
  if (/surprise unlocks/i.test(item.hint)) return date ? `Earned ${date}, thanks to a surprise.` : 'Earned with a surprise.';
  const [first, ...rest] = item.hint.split(' ');
  const verb = GERUND[first];
  if (!date) return verb ? `Earned for ${verb} ${rest.join(' ')}.` : 'Earned.';
  return verb ? `Earned ${date} for ${verb} ${rest.join(' ')}.` : `Earned ${date}.`;
}

/** What's left to go, in the hint's own words: "3 more tasks". */
function toGo(item: CollectionItem) {
  const p = item.progress!;
  const n = p.target - p.current;
  const h = item.hint;
  const unit = /task/.test(h)
    ? ['task', 'tasks']
    : /in a row/.test(h)
      ? ['day in a row', 'days in a row']
      : /different day/.test(h)
        ? ['day', 'days']
        : /areas/.test(h)
          ? ['area in one day', 'areas in one day']
          : null;
  if (!unit || p.target <= 1) return h.charAt(0).toLowerCase() + h.slice(1);
  return `${n} more ${n === 1 ? unit[0] : unit[1]}`;
}

/** The closest measurable unlock: least of the way left to go, then the fewest steps. */
function nextUp(items: CollectionItem[]) {
  const open = items.filter((i) => !i.unlocked && !i.surprise && !i.placeholder && i.progress && i.progress.target > 0);
  open.sort((a, b) => {
    const fa = (a.progress!.target - a.progress!.current) / a.progress!.target;
    const fb = (b.progress!.target - b.progress!.current) / b.progress!.target;
    return fa - fb || a.progress!.target - a.progress!.current - (b.progress!.target - b.progress!.current);
  });
  return open[0] ?? null;
}

/** The little picture at the heart of a medallion. */
export function Emblem({ item }: { item: CollectionItem }) {
  const k = short(item.id);
  if (item.surprise && !item.unlocked) return <span className="med-q">?</span>;
  switch (item.section) {
    case 'line':
      return <LineThumb id={k} />;
    case 'theme': {
      const [bg, accent, text] = THEME_SWATCH[k] ?? THEME_SWATCH.paper;
      return (
        <span className="med-theme" style={{ background: bg }}>
          <i style={{ background: accent }} />
          <b style={{ background: text }} />
        </span>
      );
    }
    case 'accent':
      return k === 'custom' ? <span className="coll-color custom" /> : <span className="coll-color" style={{ background: k }} />;
    case 'dot':
      if (isFigure(k))
        return (
          <span className="coll-figure">
            <FigureCanvas id={k} still />
          </span>
        );
      return k === 'classic' ? <span className="coll-dot" /> : <Icon name={DOT_ICON[k] ?? 'star'} size={20} />;
    case 'finish':
      return <Icon name={FINISH_ICON[k] ?? 'check'} size={20} />;
    case 'play':
      return <Icon name={PLAY_ICON[k] ?? 'leaf'} size={20} />;
    case 'recap':
      return <Icon name="sparkle" size={20} />;
    case 'icon':
      return <span className="coll-appicon" data-icon={k} />;
    case 'surprise':
      return <Icon name={SURPRISE_ICON[k] ?? 'gift'} size={20} />;
    case 'badge': {
      const label = k.startsWith('tasks-') ? k.slice(6).replace('1000', '1k') : k.startsWith('streak-') ? `${k.slice(7)}d` : null;
      return label ? <b className="med-num">{label}</b> : <Icon name={BADGE_ICON[k] ?? 'trophy'} size={20} />;
    }
    default:
      return null;
  }
}

/** Kept for the unlock moment and anywhere else that wants the small picture. */
export const Preview = Emblem;

/** A round medallion: filled when earned, an outline with a progress ring when not. */
export function Medal({ item, size = 'sm', inUse = false }: { item: CollectionItem; size?: 'sm' | 'lg'; inUse?: boolean }) {
  const locked = !item.unlocked;
  const p = locked && item.progress ? Math.min(1, item.progress.current / Math.max(1, item.progress.target)) : 0;
  const R = 29;
  const C = 2 * Math.PI * R;
  return (
    <span
      className={`med ${size}${locked ? ' locked' : ''}${item.fresh ? ' fresh' : ''}${item.placeholder ? ' later' : ''}${item.surprise && locked ? ' secret' : ''}`}
      aria-hidden="true"
    >
      {locked && (
        <svg className="med-ring" viewBox="0 0 64 64">
          <circle cx="32" cy="32" r={R} className="med-ring-bg" />
          {p > 0 && <circle cx="32" cy="32" r={R} className="med-ring-fill" strokeDasharray={`${C * p} ${C}`} transform="rotate(-90 32 32)" />}
        </svg>
      )}
      <span className="med-face">
        <Emblem item={item} />
      </span>
      {locked && !(item.surprise && locked) && (
        <span className="med-lock">
          <Icon name="lock" size={10} stroke={2.25} />
        </span>
      )}
      {inUse && (
        <span className="med-inuse">
          <Icon name="check" size={9} stroke={3} />
        </span>
      )}
    </span>
  );
}

function Detail({ item, inUse, onClose }: { item: CollectionItem; inUse: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Escape closes; the scrim handles taps outside.
  useDismiss(true, onClose);
  // Focus moves into the sheet for screen readers and keyboards, without a ring on the close button.
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const where = item.unlocked && !item.placeholder ? WHERE[item.section] : undefined;
  return toBody(
    <>
      <div className="coll-scrim" onClick={onClose} />
      <div className="coll-detail" role="dialog" aria-modal="true" aria-labelledby="coll-detail-name" ref={ref} tabIndex={-1}>
        <button type="button" className="icon-btn coll-detail-x" onClick={onClose} aria-label="Close">
          <Icon name="x" size={18} />
        </button>
        <Medal item={item} size="lg" />
        <h2 id="coll-detail-name" className="coll-detail-name">
          {item.name}
        </h2>
        <p className="coll-detail-what">{describe(item)}</p>
        <p className={`coll-detail-how${item.unlocked && !item.placeholder ? ' earned' : ''}`}>{story(item)}</p>
        {!item.unlocked && item.progress && item.progress.current > 0 && (
          <span
            className="coll-bar"
            role="progressbar"
            aria-label={`${item.progress.current} of ${item.progress.target}`}
            aria-valuenow={item.progress.current}
            aria-valuemax={item.progress.target}
          >
            <i style={{ width: `${Math.round((100 * item.progress.current) / item.progress.target)}%` }} />
          </span>
        )}
        {inUse && <p className="coll-detail-inuse">In use now</p>}
        {where && !inUse && (
          <Link
            to={where.to}
            className="btn ghost sm coll-detail-go"
            onClick={() => {
              // Breather opens right to it.
              if (item.section === 'play') {
                try {
                  localStorage.setItem('breather-item', short(item.id));
                } catch {
                  /* fine without it */
                }
              }
            }}
          >
            {where.label} <Icon name="chevron" size={12} />
          </Link>
        )}
      </div>
    </>
  );
}

/** Mark as seen: off the "new" list at once, saved in the background. */
function markSeen(ids: string[]) {
  void api('/api/collection/seen', { method: 'POST', body: { ids } }).then(() => queryClient.invalidateQueries({ queryKey: COLLECTION_KEY }));
}

export function CollectionPage() {
  const { data } = useCollection();
  const { data: settings } = useSettings();
  const [params, setParams] = useSearchParams();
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
    const t = window.setTimeout(() => markSeen(freshKey.split(',')), 2500);
    return () => window.clearTimeout(t);
  }, [freshKey]);

  const openId = params.get('item');
  const open = openId ? data?.items.find((i) => i.id === openId) : undefined;
  const show = (id: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id) n.set('item', id);
        else n.delete('item');
        return n;
      },
      { replace: true },
    );

  const next = data ? nextUp(data.items) : null;
  const allFound = data && data.found === data.total;

  return (
    <div className="page narrow">
      <PageHeader title="Collection" />
      {data && (
        <div className="coll-intro">
          <p className="coll-count">
            <b>{data.found}</b> of {data.total} found
          </p>
          <p className="coll-next">
            {allFound ? (
              'You’ve found everything. Nicely done.'
            ) : next ? (
              <button type="button" className="coll-next-btn" onClick={() => show(next.id)}>
                Next up: <b>{next.name}</b>, {toGo(next)}.
              </button>
            ) : (
              'The rest are surprises. Keep showing up and they’ll find you.'
            )}
          </p>
        </div>
      )}
      {data &&
        SECTIONS.map((sec) => {
          const items = data.items.filter((i) => i.section === sec.id);
          if (!items.length) return null;
          const got = items.filter((i) => i.unlocked && !i.placeholder).length;
          const of = items.filter((i) => !i.placeholder).length;
          return (
            <section key={sec.id} className="coll-section" aria-labelledby={`coll-${sec.id}`}>
              <h2 id={`coll-${sec.id}`} className="coll-title">
                {sec.label} <span className="faint">{got} of {of}</span>
              </h2>
              <ul className="coll-medals">
                {items.map((i) => {
                  const using = i.unlocked && inUse.has(i.id) && sec.id !== 'play';
                  return (
                    <li key={i.id}>
                      <button
                        type="button"
                        className="coll-medal-btn"
                        onClick={() => show(i.id)}
                        aria-label={`${i.name}${i.unlocked ? '' : ', locked'}${using ? ', in use' : ''}`}
                        style={{ '--i': items.indexOf(i) } as CSSProperties}
                      >
                        <Medal item={i} inUse={using} />
                        <span className="coll-medal-name">{i.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      {open && (
        <Detail
          item={open}
          inUse={open.unlocked && inUse.has(open.id) && open.section !== 'play'}
          onClose={() => {
            if (open.fresh) markSeen([open.id]);
            show(null);
          }}
        />
      )}
    </div>
  );
}
