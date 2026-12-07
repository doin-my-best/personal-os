import { useState } from 'react';
import { useAreas } from '../../areas';
import { LockBadge } from '../collection/LockBadge';
import { lineId, useLockHint } from '../collection/useUnlocked';
import { STYLES, useReducedMotion } from './registry';
import { StyleBox, forTheme } from './TimelineLayer';
import type { AreaShare, TimelineStyle } from './types';

/** Where the dot sits in a preview tile. */
const AT = 0.84;
const SHARES = [0.6, 0.25, 0.15];
const FALLBACK = ['#3E5FCB', '#D9822B', '#7A4FB5'];

function Tile({
  style,
  on,
  progress,
  mix,
  still,
  locked,
  onPick,
}: {
  style: TimelineStyle | null;
  on: boolean;
  progress: number;
  mix: AreaShare[];
  still: boolean;
  /** How to earn it, when it isn't yours yet. */
  locked: string | null;
  onPick: () => void;
}) {
  const name = style?.name ?? 'None';
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-disabled={!!locked}
      className={`tl-tile${locked ? ' locked' : ''}`}
      onClick={locked ? undefined : onPick}
      title={locked ?? style?.blurb ?? 'A plain line'}
    >
      <span className="tl-tile-name">{name}</span>
      {locked && <LockBadge hint={locked} />}
      <span className="tl-tile-stage" aria-hidden="true">
        <span className="tl-tile-track">
          <span className="tl-tile-fill" style={{ width: `${AT * 100}%` }} />
          {style && <StyleBox style={style} nowAt={AT} progress={progress} mix={mix} still={still} />}
          <span className="tl-tile-dot" style={{ left: `${AT * 100}%` }} />
        </span>
      </span>
    </button>
  );
}

/**
 * Settings → Appearance → Timeline: how the line at the top of every page shows today's progress. Each tile
 * draws the real style at the preview amount, so what you pick is what you'll see.
 */
export function TimelinePicker({
  value,
  motion,
  onSave,
}: {
  value: string;
  motion: 'on' | 'off';
  onSave: (v: { timelineStyle?: string; timelineMotion?: 'on' | 'off' }) => void;
}) {
  const [preview, setPreview] = useState(70);
  const reduced = useReducedMotion();
  const areas = useAreas();
  const lockHint = useLockHint();
  // A sample day: mostly your first area, some of the next two.
  const mix: AreaShare[] = SHARES.map((share, i) => {
    const a = areas.areas[i];
    return { id: a?.id ?? `sample${i}`, color: forTheme(a?.color ?? FALLBACK[i]), share };
  });
  const still = reduced || motion === 'off';
  const p = preview / 100;
  return (
    <section className="section" style={{ gap: 12 }}>
      <h2 className="h2">Timeline</h2>
      <p className="small muted">The line at the top of every page fills in with your progress as today’s tasks get done, in the colors of the areas you worked in.</p>
      <label className="tl-preview small">
        <span className="muted">Preview at</span>
        <input type="range" min={0} max={100} step={5} value={preview} onChange={(e) => setPreview(Number(e.target.value))} aria-label="Preview progress" />
        <output>{preview}%</output>
      </label>
      <div className="tl-grid" role="radiogroup" aria-label="Timeline style">
        {STYLES.map((s) => (
          <Tile
            key={s.id}
            style={s}
            on={value === s.id}
            progress={p}
            mix={mix}
            still={still}
            locked={lockHint(lineId(s.id))}
            onPick={() => onSave({ timelineStyle: s.id })}
          />
        ))}
        <Tile style={null} on={value === 'none'} progress={p} mix={mix} still={still} locked={null} onPick={() => onSave({ timelineStyle: 'none' })} />
      </div>
      <div className="tl-motion">
        <button
          type="button"
          role="switch"
          aria-checked={motion === 'on'}
          aria-label="Animate the timeline"
          className={`switch${motion === 'on' ? ' on' : ''}`}
          onClick={() => onSave({ timelineMotion: motion === 'on' ? 'off' : 'on' })}
        >
          <span />
        </button>
        <span className="row-title">Animate</span>
        {reduced && <span className="small muted">Your device asks for less motion, so it holds still.</span>}
      </div>
    </section>
  );
}
