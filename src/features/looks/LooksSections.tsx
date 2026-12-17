import { type CSSProperties, Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { BrandMark } from '../../components/BrandMark';
import { Icon } from '../../components/Icon';
import type { DotStyle, FinishStyle, RecapLook, Settings } from '../../settings';
import { LockBadge } from '../collection/LockBadge';
import { useKept, useLockHint, useUnlocked } from '../collection/useUnlocked';
import { buzz } from '../finish';
import { FIGURE_OFFSET, FIGURES, FigureCanvas, type FigureId } from './figures';
import { useNavigate } from 'react-router-dom';
import { useSupporter } from '../../lib/supporter';
import { FINISH_BUZZ } from './finishIds';
import { APP_ICONS } from './icons';
import { CUSTOM, type Base, PRESETS, type Preset, applyPreset, contrast, presetById, setCustomTheme } from './themes';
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
  paid,
}: {
  id: string;
  name: string;
  on: boolean;
  onPick: () => void;
  children: ReactNode;
  note?: string;
  /** Comes with Doin' More: open to supporters, and a gentle pointer to the plan for everyone else. */
  paid?: boolean;
}) {
  const collected = useUnlocked()(id);
  const hint = useLockHint()(id);
  const supporter = useSupporter();
  const kept = useKept()(id);
  const navigate = useNavigate();
  // A pack look you earned before it joined the pack stays yours.
  const unlocked = paid ? supporter || kept : collected;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-disabled={!unlocked || undefined}
      className={`look-tile${on ? ' on' : ''}${unlocked ? '' : ' locked'}${paid ? ' paid' : ''}`}
      onClick={() => (unlocked ? onPick() : paid && navigate('/settings/more'))}
      title={unlocked ? name : paid ? 'Comes with Doin’ More' : (hint ?? 'Locked')}
    >
      <span className="look-stage" aria-hidden="true">
        {children}
      </span>
      <span className="look-name">{name}</span>
      {paid && !unlocked && (
        <span className="more-badge">
          <Icon name="sparkle" size={11} /> Doin’ More
        </span>
      )}
      {!paid && !unlocked && hint && <LockBadge hint={hint} />}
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

export function ThemesSection({ value, save, custom }: { value: string; save: Save; custom?: Settings['customTheme'] }) {
  const free = PRESETS.filter((p) => !p.supporter);
  // The original four first, then the looks that joined the pack later.
  const pack = PRESETS.filter((p) => p.supporter).sort((a, b) => Number(!!a.grandfathered) - Number(!!b.grandfathered));
  const pick = (p: Preset) => save({ themePreset: p.id, accent: p.accent, headerFont: p.headerFont, bodyFont: p.bodyFont });
  return (
    <>
      <ThemeMaker on={value === 'custom'} current={value} custom={custom} save={save} />
      <section className="section" id="themes" style={{ gap: 12 }}>
        <h2 className="h2">Themes</h2>
        <p className="small muted">A whole look in one tap. Light or dark still follows your mode above, and you can change the color and fonts after.</p>
        <div className="look-grid" role="radiogroup" aria-label="Theme">
          {free.map((p, i) => (
            <Fragment key={p.id}>
              {p.more && !free[i - 1]?.more && <p className="look-group small muted">More looks</p>}
              <LookTile id={`theme:${p.id}`} name={p.name} on={value === p.id} onPick={() => pick(p)} note={p.blurb}>
                <ThemePreview p={p} />
              </LookTile>
            </Fragment>
          ))}
          <p className="look-group small muted">The supporter pack</p>
          {pack.map((p) => (
            <LookTile key={p.id} id={`theme:${p.id}`} name={p.name} on={value === p.id} onPick={() => pick(p)} note={p.blurb} paid>
              <ThemePreview p={p} />
            </LookTile>
          ))}
        </div>
      </section>
    </>
  );
}

/* ---------- The theme maker ---------- */

const MODE = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/** Starting colors for the maker: whatever theme you're in now, so you begin from something you already like. */
function seedFrom(id: string): { light: Base; dark: Base } {
  const p = presetById(id);
  const PAPER_BASE = { light: { bg: '#fbfaf8', surface: '#ffffff', text: '#1c1c1e' }, dark: { bg: '#131314', surface: '#1b1b1d', text: '#ececee' } };
  const base = (m: 'light' | 'dark') => {
    const t = m === 'light' ? p.light : p.dark;
    return t ? { bg: t.bg, surface: t.surface, text: t.text } : PAPER_BASE[m];
  };
  return { light: base('light'), dark: base('dark') };
}

const FIELDS: { key: keyof Base; label: string; note: string }[] = [
  { key: 'bg', label: 'Page', note: 'Behind everything' },
  { key: 'surface', label: 'Cards', note: 'Tiles, lists, and sheets' },
  { key: 'text', label: 'Text', note: 'Words and icons; the softer grays come from this' },
];

/**
 * Doin' More: build your own look. Pick a page, card, and text color (for light and for dark) and an accent; every
 * other tone is worked out from those. Changes show right away and save a moment after you stop.
 */
function ThemeMaker({ on, current, custom, save }: { on: boolean; current: string; custom?: Settings['customTheme']; save: Save }) {
  const supporter = useSupporter();
  const navigate = useNavigate();
  const [open, setOpen] = useState(on);
  const [mode, setMode] = useState<'light' | 'dark'>(MODE);
  const [colors, setColors] = useState(() => custom ?? seedFrom(current));
  const [accent, setAccent] = useState(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1F6F68');
  const timer = useRef<number | undefined>(undefined);
  // Follow the mode switch above, so you're always editing the colors you can see.
  useEffect(() => {
    const watch = new MutationObserver(() => setMode(MODE()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);
  const paint = (next: typeof colors) => {
    setColors(next);
    setCustomTheme(next);
    applyPreset('custom');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save({ customTheme: next, themePreset: 'custom' }), 400);
  };
  const start = () => {
    if (!supporter) return navigate('/settings/more');
    setOpen(true);
    paint(colors);
  };
  const set = (key: keyof Base, v: string) => paint({ ...colors, [mode]: { ...colors[mode], [key]: v } });
  const c = colors[mode];
  const readable = contrast(c.text, c.bg) >= 4.5 && contrast(c.text, c.surface) >= 4.5;
  const preview: Preset = { ...CUSTOM, accent, light: null, dark: null };
  return (
    <section className="section theme-maker" id="maker" style={{ gap: 12 }}>
      <div className="maker-head">
        <span className="maker-swatch" aria-hidden="true">
          <ThemePreview p={{ ...preview, light: presetById('custom').light, dark: presetById('custom').dark }} />
        </span>
        <span className="person-main">
          <h2 className="h2">Make your own</h2>
          <span className="small muted">Your own colors, down to the exact shade.</span>
        </span>
        {on && open ? null : (
          <button type="button" className={`btn sm${supporter ? ' primary' : ''}`} onClick={start}>
            {supporter ? (on ? 'Edit' : 'Start') : 'Doin’ More'}
          </button>
        )}
      </div>
      {supporter && open && (
        <div className="maker-body">
          <p className="small muted">
            Setting your <b>{mode}</b> colors. Switch the mode above to set the {mode === 'light' ? 'dark' : 'light'} ones too.
          </p>
          <ul className="rows maker-rows">
            {FIELDS.map((f) => (
              <li key={f.key} className="row">
                <label className="maker-color" style={{ background: c[f.key] }}>
                  <span className="sr-only">{f.label}</span>
                  <input type="color" value={c[f.key]} onChange={(e) => set(f.key, e.target.value)} />
                </label>
                <span className="person-main">
                  <span className="row-title">{f.label}</span>
                  <span className="small muted">{f.note}</span>
                </span>
                <HexInput value={c[f.key]} onChange={(v) => set(f.key, v)} label={f.label} />
              </li>
            ))}
            <li className="row">
              <label className="maker-color" style={{ background: accent }}>
                <span className="sr-only">Accent</span>
                <input
                  type="color"
                  value={accent}
                  onChange={(e) => {
                    setAccent(e.target.value);
                    document.documentElement.style.setProperty('--accent', e.target.value);
                    window.clearTimeout(timer.current);
                    timer.current = window.setTimeout(() => save({ accent: e.target.value }), 400);
                  }}
                />
              </label>
              <span className="person-main">
                <span className="row-title">Accent</span>
                <span className="small muted">Titles, the day line, and checks</span>
              </span>
              <HexInput
                value={accent}
                label="Accent"
                onChange={(v) => {
                  setAccent(v);
                  document.documentElement.style.setProperty('--accent', v);
                  save({ accent: v });
                }}
              />
            </li>
          </ul>
          {!readable && <p className="small maker-warn">The text may be hard to read on these colors. Try a bit more difference between them.</p>}
          <div className="maker-actions">
            <button type="button" className="btn sm" onClick={() => paint(seedFrom(current === 'custom' ? 'paper' : current))}>
              Start over
            </button>
            <button type="button" className="btn sm primary" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** A hex box that only saves a full, valid color. */
function HexInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="maker-hex"
      aria-label={`${label} color code`}
      value={draft}
      spellCheck={false}
      onChange={(e) => {
        const v = e.target.value.trim();
        setDraft(v);
        const full = /^#?[0-9a-fA-F]{6}$/.test(v) ? `#${v.replace('#', '').toLowerCase()}` : null;
        if (full) onChange(full);
      }}
      onBlur={() => setDraft(value)}
    />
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

export const FINISHES: { id: FinishStyle; name: string; paid?: boolean }[] = [
  { id: 'pop', name: 'Pop' },
  { id: 'confetti', name: 'Confetti' },
  { id: 'ripple', name: 'Ripple' },
  { id: 'bloom', name: 'Bloom' },
  { id: 'sparkle', name: 'Sparkle', paid: true },
  { id: 'stamp', name: 'Stamp', paid: true },
  { id: 'wave', name: 'Wave', paid: true },
  { id: 'firework', name: 'Firework', paid: true },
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
            paid={f.paid}
            onPick={() => {
              setPlay((p) => ({ ...p, [f.id]: (p[f.id] ?? 0) + 1 }));
              buzz(FINISH_BUZZ[f.id]);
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
      <h2 className="h2">Recap</h2>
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

/**
 * The Home Screen icon. A phone reads it when the app is added to the Home Screen, so a new pick shows the next
 * time it's added. Classic is for everyone; the other colorways come with Doin' More.
 */
export function AppIconSection({ value, save }: { value: string; save: Save }) {
  const supporter = useSupporter();
  const chosen = supporter ? value : 'classic';
  return (
    <section className="section" id="icons" style={{ gap: 12 }}>
      <h2 className="h2">App icon</h2>
      <p className="small muted">
        The icon on your Home Screen. Your phone picks it up when you add Doin’ My Best to the Home Screen, so if it’s already there,
        remove it and add it again to see the new one.
      </p>
      <div className="look-grid look-icons" role="radiogroup" aria-label="App icon">
        {APP_ICONS.map((x) => (
          <LookTile key={x.id} id={`icon:${x.id}`} name={x.name} on={x.id === chosen} onPick={() => save({ appIcon: x.id })} paid={x.id !== 'classic'}>
            <span
              className="icon-mini mark"
              style={{ background: x.bg2 ? `linear-gradient(135deg, ${x.bg}, ${x.bg2})` : x.bg, color: x.fg, '--mark-bg': x.bg2 ? 'transparent' : x.bg } as CSSProperties}
            >
              <BrandMark size={30} />
            </span>
          </LookTile>
        ))}
      </div>
    </section>
  );
}
