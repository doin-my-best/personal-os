import { useState } from 'react';
import type { PlayProps } from './Breather';
import { click, haptic, LIGHTS, newLights, press, solvedLights } from './lib';
import { Win } from './Win';

/** Lights out: each tap flips a light and its neighbors. Get them all off. */
export function LightsOut({ sound }: PlayProps) {
  const [board, setBoard] = useState(() => newLights());
  const [moves, setMoves] = useState(0);
  const [last, setLast] = useState(12);
  const [round, setRound] = useState(0);
  const done = solvedLights(board);

  const fresh = () => {
    setBoard(newLights());
    setMoves(0);
    setRound((r) => r + 1);
  };

  // When the last light goes out, a warm wave rolls out from the final tap.
  const lr = Math.floor(last / LIGHTS);
  const lc = last % LIGHTS;

  return (
    <div className="lights-wrap">
      <div className="play-board">
        <div
          key={round}
          className={`lights play-surface${done ? ' solved' : ''}`}
          style={{ gridTemplateColumns: `repeat(${LIGHTS}, 1fr)` }}
        >
          {board.map((on, i) => {
            const d = Math.hypot(Math.floor(i / LIGHTS) - lr, (i % LIGHTS) - lc);
            return (
              <button
                key={i}
                type="button"
                className={`light${on ? ' on' : ''}`}
                style={done ? { animationDelay: `${Math.round(d * 70)}ms` } : undefined}
                aria-label={`Light ${Math.floor(i / LIGHTS) + 1}, ${(i % LIGHTS) + 1}: ${on ? 'on' : 'off'}`}
                disabled={done}
                onClick={() => {
                  const next = press(board, i);
                  setBoard(next);
                  setLast(i);
                  setMoves((m) => m + 1);
                  click(sound, on ? 0.8 : 1.2);
                  haptic(solvedLights(next) ? [20, 60, 30] : 6);
                }}
              />
            );
          })}
        </div>
        {done && <Win title="Lights out." line={`Nicely done. ${moves} ${moves === 1 ? 'move' : 'moves'}.`} action="New puzzle" onAction={fresh} />}
      </div>
      <div className="play-foot">
        <span className="play-count">{done ? 'Every light is off.' : `${moves} ${moves === 1 ? 'move' : 'moves'}`}</span>
        {!done && (
          <button type="button" className="btn" onClick={fresh}>
            New puzzle
          </button>
        )}
      </div>
    </div>
  );
}
