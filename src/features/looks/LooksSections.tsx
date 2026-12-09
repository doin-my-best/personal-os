import { type CSSProperties, Fragment, type ReactNode, useEffect, useState } from 'react';
import { BrandMark } from '../../components/BrandMark';
import { Icon } from '../../components/Icon';
import type { DotStyle, FinishStyle, RecapLook, Settings } from '../../settings';
import { LockBadge } from '../collection/LockBadge';
import { useLockHint, useUnlocked } from '../collection/useUnlocked';
import { buzz } from '../finish';
import { FIGURE_OFFSET, FIGURES, FigureCanvas, type FigureId } from './figures';
import { PRESETS, type Preset } from './themes';
import './looks.css';

/**
 * Settings → Appearance: the looks you can pick and the ones still to unlock. Each picker is a grid of tiles;
 * a locked tile shows what it takes to earn it and can't be chosen yet.
 */

type Save = (body: Partial<Settings>) => unknown;

function LookTile({
  id,
  name,
  on,
  onPick,
  children,
  note,
}: {
  id: string;
  name: string;
  on: boolean;
  onPick: () => void;
  children: ReactNode;
  note?: string;
}) {
  const unlocked = useUnlocked()(id);
  const hint = useLockHint()(id);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-disabled={!unlocked || undefined}
      className={`look-tile${on ? ' on' : ''}${unlocked ? '' : ' locked'}`}
      onClick={() => unlocked && onPick()}
      title={unlocked ? name : (hint ?? 'Locked')}
    >
      <span className="look-stage" aria-hidden="true">
        {children}
      </span>
      <span className="look-name">{name}</span>
      {!unlocked && hint && <LockBadge hint={hint} />}
      {unlocked && note && <span className="look-note">{note}</span>}
    </button>
  );
}

/* ---------- Themes ---------- */

/** Paper has no overrides, so its preview needs its tones spelled out. */
const PAPER = {
  light: { bg: '#fbfaf8', surface: '#ffffff', line: '#e2dfd8', text: '#1c1c1e', text3: '#85858b' },
  dark: { bg: '#131314', surface: '#1b1b1d', line: '#343437', text: '#ececee', text3: '#8a8a91' },
};

function ThemePreview({ p }: { p: Preset }) {
  const dark = document.documentElement.dataset.theme === 'dark';
  const t = (dark ? p.dark : p.light) ?? (dark ? PAPER.dark : PAPER.light);
  const accent = dark ? `color-mix(in srgb, ${p.accent} 55%, white)` : p.accent;
  return (
    <span className="theme-mini" style={{ background: t.bg, borderColor: t.line }}>
      <span className="theme-mini-line" style={{ background: t.line }}>
        <i style={{ background: accent, width: '62%' }} />
        <b style={{ background: accent, left: '62%', boxShadow: `0 0 0 2px ${t.bg}` }} />
      </span>
      <span className="theme-mini-card" style={{ background: t.surface, borderColor: t.line }}>
        <i style={{ borderColor: accent, background: accent }} />
        <span style={{ background: t.text }} />
      </span>
      <span className="theme-mini-card" style={{ background: t.surface, borderColor: t.line }}>
        <i style={{ borderColor: t.text3 }} />
        <span style={{ background: t.text3 }} />
      </span>
    </span>
  );
}

export function ThemesSection({ value, save }: { value: string; save: Save }) {
  return (
    <section className="section" id="themes" style={{ gap: 12 }}>
      <h2 className="h2">Themes</h2>
      <p className="small muted">A whole look in one tap. Light or dark still follows your mode above, and you can change the color and fonts after.</p>
      <div className="look-grid" role="radiogroup" aria-label="Theme">
        {PRESETS.map((p, i) => (
          <Fragment key={p.id}>
            {p.more && !PRESETS[i - 1]?.more && <p className="look-group small muted">More looks</p>}
          <LookTile
            id={`theme:${p.id}`}
            name={p.name}
            on={value === p.id}
            onPick={() => save({ themePreset: p.id, accent: p.accent, headerFont: p.headerFont, bodyFont: p.bodyFont })}
            note={p.blurb}
          >
            <ThemePreview p={p} />
          </LookTile>
          </Fragment>
        ))}
      </div>
    </section>
  );
}

/* ---------- The now-dot ---------- */

export const DOTS: { id: DotStyle; name: string }[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'star', name: 'Star' },
  { id: 'sun', name: 'Sun' },
  { id: 'heart', name: 'Heart' },
  { id: 'plane', name: 'Arrow' },
];

export function DotsSection({ value, save }: { value: DotStyle; save: Save }) {
  return (
    <section className="section" id="dots" style={{ gap: 12 }}>
      <h2 className="h2">The dot</h2>
      <p className="small muted">The dot on your line that marks right now.</p>
      <h3 className="h2 look-group">Classic</h3>
      <div className="look-grid" role="radiogroup" aria-label="Classic dots">
        {DOTS.map((d) => (
          <LookTile key={d.id} id={`dot:${d.id}`} name={d.name} on={value === d.id} onPick={() => save({ dotStyle: d.id })}>
            <span className="look-line" data-dot={d.id}>
              <span className="tl-tile-track">
                <span className="tl-tile-fill" style={{ width: '64%' }} />
                <span className="tl-tile-dot" style={{ left: '64%' }} />
              </span>
            </span>
          </LookTile>
        ))}
      </div>
      <h3 className="h2 look-group">Figures</h3>
      <p className="small muted">A little person stands in for the dot. Hover or pick one to see it move.</p>
      <div className="look-grid" role="radiogroup" aria-label="Figures">
        {FIGURES.map((f) => (
          <FigureTile key={f.id} id={f.id} name={f.name} on={value === f.id} onPick={() => save({ dotStyle: f.id })} />
        ))}
      </div>
    </section>
  );
}

/** A figure's tile holds still until it's hovered or chosen, to save battery. */
function FigureTile({ id, name, on, onPick }: { id: FigureId; name: string; on: boolean; onPick: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <span className="look-tile-wrap" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
      <LookTile id={`dot:${id}`} name={name} on={on} onPick={onPick}>
        <span className="look-line figure">
          <span className="tl-tile-track">
            <span className="tl-tile-fill" style={{ width: '58%' }} />
            <FigureCanvas id={id} still={!(hover || on)} className="tile-figure" style={{ left: '58%', marginLeft: FIGURE_OFFSET.left, marginTop: FIGURE_OFFSET.top }} />
          </span>
        </span>
      </LookTile>
    </span>
  );
}

/* ---------- The finish moment ---------- */

export const FINISHES: { id: FinishStyle; name: string }[] = [
  { id: 'pop', name: 'Pop' },
  { id: 'confetti', name: 'Confetti' },
  { id: 'ripple', name: 'Ripple' },
  { id: 'bloom', name: 'Bloom' },
];

/**
 * A pretend task that checks itself off whenever its tile is tapped, holds for a beat, then quietly unchecks
 * so it's ready to play again.
 */
function FinishPreview({ id, play }: { id: FinishStyle; play: number }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!play) return;
    setDone(true);
    const t = window.setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [play]);
  return (
    <span className="look-finish" data-finish={id}>
      <span key={play} className={`row${done ? ' done-anim' : ' resting'}`} style={{ '--area-c': 'var(--accent)' } as CSSProperties}>
        {/* A look-alike check: the tile itself is the button. */}
        <span className={`check${done ? ' on' : ''}`}>
          <Icon name="check" size={13} stroke={3} />
        </span>
        <span className="look-finish-bar" />
      </span>
    </span>
  );
}

export function FinishSection({ value, save }: { value: FinishStyle; save: Save }) {
  const [play, setPlay] = useState<Record<string, number>>({});
  // Show the one you have once, shortly after the page opens.
  useEffect(() => {
    const t = window.setTimeout(() => setPlay((p) => ({ ...p, [value]: (p[value] ?? 0) + 1 })), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <section className="section" id="finish" style={{ gap: 12 }}>
      <h2 className="h2">Finish moment</h2>
      <p className="small muted">What checking something off looks like. Tap one to see it, and tap again to replay.</p>
      <div className="look-grid" role="radiogroup" aria-label="Finish moment">
        {FINISHES.map((f) => (
          <LookTile
            key={f.id}
            id={`finish:${f.id}`}
            name={f.name}
            on={value === f.id}
            onPick={() => {
              setPlay((p) => ({ ...p, [f.id]: (p[f.id] ?? 0) + 1 }));
              buzz();
              if (value !== f.id) save({ finishStyle: f.id });
            }}
          >
            <FinishPreview id={f.id} play={play[f.id] ?? 0} />
          </LookTile>
        ))}
      </div>
    </section>
  );
}

/* ---------- Recap looks ---------- */

export const RECAPS: { id: RecapLook; name: string; blurb: string }[] = [
  { id: 'classic', name: 'Classic', blurb: 'Bold color, big numbers.' },
  { id: 'polaroid', name: 'Polaroid', blurb: 'Snapshots on a warm table.' },
  { id: 'neon', name: 'Neon', blurb: 'Your week, lit up at night.' },
];

export function RecapLookSection({ value, save }: { value: RecapLook; save: Save }) {
  return (
    <section className="section" id="recap" style={{ gap: 12 }}>
      <h2 className="h2">Weekly recap</h2>
      <p className="small muted">How your week in review is dressed.</p>
      <div className="look-grid" role="radiogroup" aria-label="Recap look">
        {RECAPS.map((r) => (
          <LookTile key={r.id} id={`recap:${r.id}`} name={r.name} on={value === r.id} onPick={() => save({ recapLook: r.id })} note={r.blurb}>
            <span className={`recap-mini ${r.id}`}>
              <span className="recap-mini-card">
                <small>Done this week</small>
                <b>24</b>
              </span>
            </span>
          </LookTile>
        ))}
      </div>
    </section>
  );
}

/* ---------- App icons (a placeholder until the iPhone app) ---------- */

const ICONS: { id: string; name: string; bg: string; fg: string; ring: string }[] = [
  { id: 'classic', name: 'Classic', bg: '#1F6F68', fg: '#ffffff', ring: '#1F6F68' },
  { id: 'night', name: 'Night', bg: '#0e1220', fg: '#c7d4ff', ring: '#0e1220' },
  { id: 'sunrise', name: 'Sunrise', bg: '#F3B58A', fg: '#5a2a10', ring: '#F3B58A' },
];

export function AppIconSection() {
  return (
    <section className="section" id="icons" style={{ gap: 12 }}>
      <h2 className="h2">App icon</h2>
      <p className="small muted">Coming with the iPhone app. Pick one then.</p>
      <div className="look-grid" role="radiogroup" aria-label="App icon">
        {ICONS.map((x) => (
          <LookTile key={x.id} id={`icon:${x.id}`} name={x.name} on={x.id === 'classic'} onPick={() => undefined} note={x.id === 'classic' ? 'In use' : 'Coming soon'}>
            <span className="icon-mini mark" style={{ background: x.bg, color: x.fg, '--mark-bg': x.ring } as CSSProperties}>
              <BrandMark size={30} />
            </span>
          </LookTile>
        ))}
      </div>
    </section>
  );
}
