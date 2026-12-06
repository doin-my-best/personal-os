import { useState } from 'react';
import type { PlayProps } from './Breather';
import { click, haptic, movable, newTiles, slide, solvedTiles } from './lib';
import { Win } from './Win';

/** The classic 8-puzzle: slide tiles into the gap until 1 to 8 are back in order. */
export function Tiles({ sound }: PlayProps) {
  const [tiles, setTiles] = useState(() => newTiles());
  const [moves, setMoves] = useState(0);
  const done = solvedTiles(tiles);
  const shuffle = () => {
    setTiles(newTiles());
    setMoves(0);
  };
  const can = movable(tiles);

  return (
    <div className="tiles-wrap">
      <div className="play-board">
      <div className={`tiles play-surface${done ? ' solved' : ''}`}>
        {/* Each tile keeps its own element and moves by position, so slides animate. */}
        {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
          const i = tiles.indexOf(n);
          return (
            <button
              key={n}
              type="button"
              className={`tile${can.includes(i) ? ' can' : ''}`}
              style={{
                transform: `translate(${(i % 3) * 100}%, ${Math.floor(i / 3) * 100}%)`,
                ...(done ? { ['--wave' as string]: `${(n - 1) * 60}ms` } : {}),
              }}
              aria-label={`Tile ${n}`}
              disabled={done}
              onClick={() => {
                const next = slide(tiles, i);
                if (!next) {
                  haptic(3);
                  return;
                }
                setTiles(next);
                setMoves((m) => m + 1);
                click(sound, 0.7);
                haptic(solvedTiles(next) ? [20, 60, 30] : 6);
              }}
            >
              <span>{n}</span>
            </button>
          );
        })}
      </div>
      {done && <Win title="Solved." line={`Beautiful. ${moves} ${moves === 1 ? 'move' : 'moves'}.`} action="Shuffle again" onAction={shuffle} delay={750} />}
      </div>
      <div className="play-foot">
        <span className="play-count">{done ? '1 to 8, all in order.' : `${moves} ${moves === 1 ? 'move' : 'moves'}`}</span>
        {!done && (
          <button type="button" className="btn" onClick={shuffle}>
            Shuffle
          </button>
        )}
      </div>
    </div>
  );
}
