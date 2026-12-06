import { useState } from 'react';
import type { PlayProps } from './Breather';
import { click, haptic, LIGHTS, newLights, press, solvedLights } from './lib';

/** Lights out: each tap flips a light and its neighbors. Get them all off. */
export function LightsOut({ sound }: PlayProps) {
  const [board, setBoard] = useState(() => newLights());
  const [moves, setMoves] = useState(0);
  const done = solvedLights(board);

  const fresh = () => {
    setBoard(newLights());
    setMoves(0);
  };

  return (
    <div className="lights-wrap">
      <div className={`lights play-surface${done ? ' solved' : ''}`} style={{ gridTemplateColumns: `repeat(${LIGHTS}, 1fr)` }}>
        {board.map((on, i) => (
          <button
            key={i}
            type="button"
            className={`light${on ? ' on' : ''}`}
            aria-label={`Light ${Math.floor(i / LIGHTS) + 1}, ${(i % LIGHTS) + 1}: ${on ? 'on' : 'off'}`}
            disabled={done}
            onClick={() => {
              const next = press(board, i);
              setBoard(next);
              setMoves((m) => m + 1);
              click(sound, on ? 0.8 : 1.2);
              haptic(solvedLights(next) ? 30 : 6);
            }}
          />
        ))}
      </div>
      <div className="play-foot">
        <span className="play-count">{done ? `All dark in ${moves} moves. Nicely done.` : `${moves} ${moves === 1 ? 'move' : 'moves'}`}</span>
        <button type="button" className="btn" onClick={fresh}>
          New puzzle
        </button>
      </div>
    </div>
  );
}
