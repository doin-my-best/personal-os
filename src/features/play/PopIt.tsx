import { useRef, useState } from 'react';
import type { PlayProps } from './Breather';
import { haptic, pop, reducedMotion } from './lib';

const COLS = 6;
const ROWS = 6;
const N = COLS * ROWS;
/** One soft color per row, like the toy. */
const ROW_COLORS = ['#e57373', '#f0a35e', '#f2cf63', '#7cc08a', '#6fa8dc', '#9a86d6'];

/** A pop-it fidget: press every bubble in, then flip it over and do it again. */
export function PopIt({ sound }: PlayProps) {
  const [pressed, setPressed] = useState<boolean[]>(() => Array(N).fill(false));
  const [flips, setFlips] = useState(0);
  const [flipping, setFlipping] = useState(false);
  const down = useRef(false);
  const state = useRef(pressed);
  state.current = pressed;
  const left = pressed.filter((x) => !x).length;

  const push = (i: number) => {
    if (state.current[i] || flipping) return;
    const next = state.current.slice();
    next[i] = true;
    state.current = next;
    setPressed(next);
    pop(sound, 0.6 + Math.random() * 0.15);
    haptic(next.every(Boolean) ? [10, 40, 18] : 6);
  };
  const at = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const i = el?.closest<HTMLElement>('[data-pop]')?.dataset.pop;
    if (i != null) push(Number(i));
  };

  const flip = () => {
    haptic(12);
    if (reducedMotion()) {
      setPressed(Array(N).fill(false));
      setFlips((f) => f + 1);
      return;
    }
    // Rows turn over one after another; halfway through, the bubbles pop back up on the other side.
    setFlipping(true);
    window.setTimeout(() => {
      setPressed(Array(N).fill(false));
      setFlips((f) => f + 1);
    }, 300);
    window.setTimeout(() => setFlipping(false), 700);
  };

  return (
    <div className="popit-wrap">
      <div
        className={`popit play-surface${flipping ? ' flipping' : ''}${flips % 2 ? ' back' : ''}`}
        style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }}
        onPointerDown={(e) => {
          down.current = true;
          // Let the finger slide across bubbles instead of sticking to the first one.
          try {
            (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
          } catch {
            /* no capture to release */
          }
          at(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => down.current && at(e.clientX, e.clientY)}
        onPointerUp={() => (down.current = false)}
        onPointerLeave={() => (down.current = false)}
        onPointerCancel={() => (down.current = false)}
      >
        {pressed.map((p, i) => {
          const row = Math.floor(i / COLS);
          return (
            <span
              key={i}
              data-pop={i}
              className={`pop${p ? ' in' : ''}`}
              style={{ ['--c' as string]: ROW_COLORS[row], animationDelay: flipping ? `${row * 45}ms` : undefined }}
              aria-hidden="true"
            />
          );
        })}
      </div>
      <div className="play-foot">
        {left ? (
          <span className="play-count">{left} to go</span>
        ) : (
          <>
            <span className="play-count">All pressed. So satisfying.</span>
            <button type="button" className="btn primary" onClick={flip}>
              Flip it
            </button>
          </>
        )}
      </div>
    </div>
  );
}
