import { type ComponentType, useEffect, useRef, useState } from 'react';
import { useCollection, useLockHint } from '../collection/useUnlocked';
import '../collection/collection.css';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { Breathe } from './Breathe';
import { Bubbles } from './Bubbles';
import { ColorSort } from './ColorSort';
import { Doodle } from './Doodle';
import { haptic } from './lib';
import { LightsOut } from './LightsOut';
import { PopIt } from './PopIt';
import { Rain } from './Rain';
import { Ripples } from './Ripples';
import { Sand } from './Sand';
import { Spinner } from './Spinner';
import { Switches } from './Switches';
import { Tiles } from './Tiles';
import './play.css';

/* Breather: a full-screen shelf of fidgets and tiny puzzles, one at a time, with arrows to move between them. */

export type PlayProps = { sound: boolean };

const ITEMS: { id: string; name: string; line: string; C: ComponentType<PlayProps> }[] = [
  { id: 'bubbles', name: 'Bubble wrap', line: 'Pop as many as you like.', C: Bubbles },
  { id: 'spinner', name: 'Spinner', line: 'Give it a flick.', C: Spinner },
  { id: 'switches', name: 'Switches', line: 'Click, clack, click.', C: Switches },
  { id: 'lights', name: 'Lights out', line: 'Turn every light off. Each tap flips its neighbors too.', C: LightsOut },
  { id: 'tiles', name: 'Sliding tiles', line: 'Put 1 to 8 back in order.', C: Tiles },
  { id: 'ripples', name: 'Ripples', line: 'Tap or drag. Watch it settle.', C: Ripples },
  { id: 'breathe', name: 'Breathe', line: 'In for 4, hold for 4, out for 6.', C: Breathe },
  { id: 'sand', name: 'Zen garden', line: 'Rake slow lines in the sand.', C: Sand },
  { id: 'sort', name: 'Color sort', line: 'One color to a tube. No rush.', C: ColorSort },
  { id: 'popit', name: 'Pop it', line: 'Press them all, then flip it over.', C: PopIt },
  { id: 'doodle', name: 'Doodle', line: 'Draw anything. Fading ink lets it go.', C: Doodle },
  { id: 'rain', name: 'Rain', line: 'Watch it run down the glass. Tap for a drop.', C: Rain },
];

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

export function BreatherPage() {
  const nav = useNavigate();
  const [at, setAt] = useState(() => {
    const i = ITEMS.findIndex((x) => x.id === read('breather-item'));
    return i < 0 ? 0 : i;
  });
  const [sound, setSound] = useState(() => read('breather-sound') === 'on');
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const lockHint = useLockHint();
  const { data: coll } = useCollection();

  useEffect(() => write('breather-item', ITEMS[at].id), [at]);
  useEffect(() => write('breather-sound', sound ? 'on' : 'off'), [sound]);

  const go = (d: number) => {
    setAt((i) => (i + d + ITEMS.length) % ITEMS.length);
    haptic(6);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // Nothing behind it should scroll while it's open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function close() {
    if ((window.history.state?.idx ?? 0) > 0) nav(-1);
    else nav('/more');
  }

  // A clear sideways swipe moves between items, but never one that starts on something you play with.
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('.play-surface, button, input')) return;
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: React.PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) go(dx < 0 ? 1 : -1);
  };

  const item = ITEMS[at];
  // Locked ones still show up in the line-up, with how to earn them.
  const locked = lockHint(`play:${item.id}`);
  const progress = coll?.items.find((x) => x.id === `play:${item.id}`)?.progress;
  return (
    <div className="breather" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => (swipe.current = null)}>
      <header className="breather-top">
        <button type="button" className="breather-icon" onClick={close} aria-label="Close Breather">
          <Icon name="x" size={20} />
        </button>
        <span className="breather-brand">Breather</span>
        <button
          type="button"
          className="breather-icon"
          onClick={() => setSound((x) => !x)}
          aria-label={sound ? 'Turn sound off' : 'Turn sound on'}
          aria-pressed={sound}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 10v4h4l5 4V6L8 10H4Z" />
            {sound ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="m17 9 5 6m0-6-5 6" />}
          </svg>
        </button>
      </header>

      <div className="breather-title">
        <h1>{item.name}</h1>
        <p>{item.line}</p>
      </div>

      <div className="breather-stage" key={item.id}>
        {locked ? (
          <div className="play-locked">
            <Icon name="lock" size={22} />
            <span>{locked}</span>
            {progress && (
              <span className="coll-bar" aria-hidden="true">
                <i style={{ width: `${Math.round((100 * progress.current) / progress.target)}%` }} />
              </span>
            )}
          </div>
        ) : (
          <item.C sound={sound} />
        )}
      </div>

      <nav className="breather-nav" aria-label="Fidgets and puzzles">
        <button type="button" className="breather-arrow" onClick={() => go(-1)} aria-label="Previous">
          <Icon name="chevronLeft" size={22} />
        </button>
        <div className={`breather-dots${ITEMS.length > 9 ? ' many' : ''}`} role="tablist">
          {ITEMS.map((x, i) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={i === at}
              aria-label={x.name}
              className={i === at ? 'on' : ''}
              onClick={() => setAt(i)}
            />
          ))}
        </div>
        <button type="button" className="breather-arrow" onClick={() => go(1)} aria-label="Next">
          <Icon name="chevronRight" size={22} />
        </button>
      </nav>
    </div>
  );
}
