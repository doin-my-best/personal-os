import { useEffect, useState } from 'react';
import type { PlayProps } from './Breather';
import { haptic } from './lib';

const PHASES = [
  { cue: 'Breathe in', secs: 4, scale: 1 },
  { cue: 'Hold', secs: 4, scale: 1 },
  { cue: 'Breathe out', secs: 6, scale: 0.55 },
] as const;

/** A gentle breathing guide: 4 in, 4 hold, 6 out. */
export function Breathe(_: PlayProps) {
  const [on, setOn] = useState(false);
  const [st, setSt] = useState({ phase: 0, left: PHASES[0].secs as number, rounds: 0 });

  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => {
      setSt((s) => {
        if (s.left > 1) return { ...s, left: s.left - 1 };
        const phase = (s.phase + 1) % PHASES.length;
        return { phase, left: PHASES[phase].secs, rounds: s.rounds + (phase === 0 ? 1 : 0) };
      });
    }, 1000);
    return () => clearInterval(t);
  }, [on]);

  // A soft tap at each change of phase.
  useEffect(() => {
    if (on) haptic(8);
  }, [st.phase, on]);

  const p = PHASES[st.phase];
  const scale = on ? p.scale : 0.55;
  return (
    <div className="breathe-wrap">
      <div className="breathe play-surface" aria-live="polite">
        <div className="breathe-ring" style={{ transform: `scale(${scale})`, transitionDuration: on ? `${p.secs}s` : '0.6s' }} />
        <div className="breathe-text">
          {on ? (
            <>
              <strong>{p.cue}</strong>
              <span>{st.left}</span>
            </>
          ) : (
            <strong>Ready when you are</strong>
          )}
        </div>
      </div>
      <div className="play-foot">
        <span className="play-count">{st.rounds ? `${st.rounds} ${st.rounds === 1 ? 'breath' : 'breaths'}` : ''}</span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setOn((x) => !x);
            setSt((s) => ({ phase: 0, left: PHASES[0].secs, rounds: on ? 0 : s.rounds }));
          }}
        >
          {on ? 'Stop' : 'Start'}
        </button>
      </div>
    </div>
  );
}
