import { useState } from 'react';
import type { PlayProps } from './Breather';
import { canPour, click, haptic, newSort, pop, pour, SORT_DEPTH, solvedSort, type Tubes } from './lib';
import { Win } from './Win';

/** Ball colors: the app's default area colors, so it feels like part of the family. */
const COLORS = ['#3e5fcb', '#d9822b', '#7a4fb5', '#c2417a'];

/** Classic ball sort: tap a tube to lift its top ball, tap another to drop it. One color per tube wins. */
export function ColorSort({ sound }: PlayProps) {
  const [level, setLevel] = useState(1);
  const [tubes, setTubes] = useState<Tubes>(() => newSort(3));
  const [history, setHistory] = useState<Tubes[]>([]);
  const [held, setHeld] = useState<number | null>(null);
  const [shake, setShake] = useState<number | null>(null);
  const done = solvedSort(tubes);

  const start = (lv: number) => {
    setLevel(lv);
    setTubes(newSort(lv === 1 ? 3 : 4));
    setHistory([]);
    setHeld(null);
  };

  const tap = (i: number) => {
    if (done) return;
    if (held === null) {
      if (!tubes[i].length) return;
      setHeld(i);
      click(sound, 1.3);
      haptic(4);
      return;
    }
    if (held === i) {
      setHeld(null);
      return;
    }
    if (canPour(tubes, held, i)) {
      const next = pour(tubes, held, i);
      setHistory((h) => [...h, tubes]);
      setTubes(next);
      setHeld(null);
      pop(sound, 1.1);
      haptic(solvedSort(next) ? [20, 60, 30] : 6);
    } else {
      setShake(i);
      window.setTimeout(() => setShake(null), 320);
      haptic([4, 30, 4]);
      setHeld(null);
    }
  };

  return (
    <div className="sort-wrap">
      <div className="play-board">
        <div className={`sort play-surface${done ? ' solved' : ''}`} style={{ gridTemplateColumns: `repeat(${tubes.length}, 1fr)` }}>
          {tubes.map((t, i) => (
            <button
              key={i}
              type="button"
              className={`tube${held === i ? ' held' : ''}${shake === i ? ' nope' : ''}`}
              aria-label={`Tube ${i + 1}: ${t.length ? `${t.length} ${t.length === 1 ? 'ball' : 'balls'}` : 'empty'}`}
              onClick={() => tap(i)}
            >
              {Array.from({ length: SORT_DEPTH }, (_, k) => {
                const c = t[k];
                const top = k === t.length - 1;
                return (
                  <span
                    key={k}
                    className={`ball${c === undefined ? ' empty' : ''}${top && held === i ? ' lift' : ''}`}
                    style={c === undefined ? undefined : { background: COLORS[c], animationDelay: done ? `${i * 90 + k * 40}ms` : undefined }}
                  />
                );
              })}
            </button>
          ))}
        </div>
        {done && <Win title="Sorted." line={`Lovely. ${history.length} moves.`} action="Next level" onAction={() => start(level + 1)} />}
      </div>
      <div className="play-foot">
        <span className="play-count">
          Level {level} · {history.length} {history.length === 1 ? 'move' : 'moves'}
        </span>
        {!done && (
          <>
            <button
              type="button"
              className="btn"
              disabled={!history.length}
              onClick={() => {
                setTubes(history[history.length - 1]);
                setHistory((h) => h.slice(0, -1));
                setHeld(null);
              }}
            >
              Undo
            </button>
            <button type="button" className="btn" onClick={() => start(level)}>
              New
            </button>
          </>
        )}
      </div>
    </div>
  );
}
