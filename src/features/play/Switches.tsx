import { useRef, useState } from 'react';
import type { PlayProps } from './Breather';
import { click, haptic } from './lib';

const DETENTS = 12;
const STEP = 270 / (DETENTS - 1); // the knob turns through 270°

/** A panel of satisfying controls that don't do anything at all. */
export function Switches({ sound }: PlayProps) {
  const [toggles, setToggles] = useState([true, false, false, true]);
  const [lit, setLit] = useState([false, false, false]);
  const [knob, setKnob] = useState(4);
  const [notch, setNotch] = useState(2);
  const knobDrag = useRef<{ y: number; start: number } | null>(null);

  const tick = (p = 1) => {
    click(sound, p);
    haptic(6);
  };

  return (
    <div className="switches play-surface">
      <div className="sw-row">
        {toggles.map((on, i) => (
          <button
            key={i}
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`Switch ${i + 1}`}
            className={`sw-toggle${on ? ' on' : ''}`}
            onClick={() => {
              setToggles((t) => t.map((x, j) => (j === i ? !x : x)));
              tick(on ? 0.8 : 1.1);
            }}
          >
            <span />
          </button>
        ))}
      </div>

      <div className="sw-row">
        {lit.map((on, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={on}
            aria-label={`Button ${i + 1}`}
            className={`sw-button${on ? ' on' : ''}`}
            style={{ ['--c' as string]: ['var(--work)', 'var(--family)', 'var(--personal)'][i] }}
            onClick={() => {
              setLit((l) => l.map((x, j) => (j === i ? !x : x)));
              tick(0.6);
            }}
          />
        ))}
      </div>

      <div className="sw-row sw-knob-row">
        <div
          className="sw-knob"
          role="slider"
          tabIndex={0}
          aria-label="Knob"
          aria-valuemin={0}
          aria-valuemax={DETENTS - 1}
          aria-valuenow={knob}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            knobDrag.current = { y: e.clientY, start: knob };
          }}
          onPointerMove={(e) => {
            const d = knobDrag.current;
            if (!d) return;
            // Drag up to turn right, down to turn left; a detent every 14px.
            const next = Math.max(0, Math.min(DETENTS - 1, d.start + Math.round((d.y - e.clientY) / 14)));
            if (next !== knob) {
              setKnob(next);
              tick(0.9 + next / DETENTS);
            }
          }}
          onPointerUp={() => (knobDrag.current = null)}
          onPointerCancel={() => (knobDrag.current = null)}
          onKeyDown={(e) => {
            const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            const next = Math.max(0, Math.min(DETENTS - 1, knob + d));
            if (next !== knob) {
              setKnob(next);
              tick();
            }
          }}
        >
          {Array.from({ length: DETENTS }, (_, i) => (
            <i key={i} className={i <= knob ? 'on' : ''} style={{ transform: `rotate(${-135 + i * STEP}deg) translateY(-46px)` }} />
          ))}
          <span className="sw-knob-cap" style={{ transform: `rotate(${-135 + knob * STEP}deg)` }}>
            <b />
          </span>
        </div>
        <span className="play-count">{knob}</span>
      </div>

      <div className="sw-row sw-slider-row">
        <input
          type="range"
          min={0}
          max={5}
          step={1}
          value={notch}
          aria-label="Notched slider"
          className="sw-slider"
          style={{ ['--p' as string]: `${(notch / 5) * 100}%` }}
          onChange={(e) => {
            setNotch(Number(e.target.value));
            tick(0.8 + Number(e.target.value) / 10);
          }}
        />
        <div className="sw-notches" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} className={i <= notch ? 'on' : ''} />
          ))}
        </div>
      </div>
    </div>
  );
}
