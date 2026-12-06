import { useRef, useState } from 'react';
import type { PlayProps } from './Breather';
import { haptic, pop } from './lib';

const COLS = 5;
const ROWS = 7;
const N = COLS * ROWS;

/** A sheet of bubble wrap. Slide a finger across to pop a whole row. */
export function Bubbles({ sound }: PlayProps) {
  const [popped, setPopped] = useState<boolean[]>(() => Array(N).fill(false));
  const [sheets, setSheets] = useState(0);
  const down = useRef(false);
  const left = popped.filter((x) => !x).length;

  const state = useRef(popped);
  state.current = popped;
  const burst = (i: number) => {
    if (state.current[i]) return;
    pop(sound, 0.85 + Math.random() * 0.3);
    haptic(7);
    const next = state.current.slice();
    next[i] = true;
    state.current = next;
    setPopped(next);
  };
  // Dragging a finger across pops whatever it passes over.
  const at = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const i = el?.dataset.bubble;
    if (i != null) burst(Number(i));
  };

  return (
    <div className="bubbles-wrap">
      <div
        className="bubbles play-surface"
        style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }}
        onPointerDown={(e) => {
          down.current = true;
          (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
          at(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => down.current && at(e.clientX, e.clientY)}
        onPointerUp={() => (down.current = false)}
        onPointerLeave={() => (down.current = false)}
        onPointerCancel={() => (down.current = false)}
      >
        {popped.map((p, i) => (
          <span key={`${sheets}-${i}`} data-bubble={i} className={`bubble${p ? ' popped' : ''}`} aria-hidden="true" />
        ))}
      </div>
      <div className="play-foot">
        {left ? (
          <span className="play-count">{left} left</span>
        ) : (
          <>
            <span className="play-count">All popped. Lovely.</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPopped(Array(N).fill(false));
                setSheets((s) => s + 1);
              }}
            >
              Fresh sheet
            </button>
          </>
        )}
      </div>
    </div>
  );
}
