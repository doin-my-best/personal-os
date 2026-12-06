import { useEffect, useRef, useState } from 'react';
import type { PlayProps } from './Breather';
import { click, haptic, reducedMotion } from './lib';

/** A fidget spinner: flick it and it coasts to a stop. */
export function Spinner({ sound }: PlayProps) {
  const el = useRef<HTMLDivElement>(null);
  const angle = useRef(0);
  const vel = useRef(0); // degrees per ms
  const drag = useRef<{ a: number; t: number; last: number } | null>(null);
  const turns = useRef(0);
  const [spins, setSpins] = useState(0);
  const [speed, setSpeed] = useState(0);

  const centerAngle = (x: number, y: number) => {
    const r = el.current!.getBoundingClientRect();
    return (Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)) * 180) / Math.PI;
  };

  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(48, now - prev);
      prev = now;
      if (!drag.current && Math.abs(vel.current) > 0.0005) {
        angle.current += vel.current * dt;
        // Bearings: a little friction, more at low speed so it settles nicely.
        vel.current *= Math.pow(0.9985, dt);
        if (Math.abs(vel.current) < 0.01) vel.current *= Math.pow(0.99, dt);
      }
      const t = Math.floor(Math.abs(angle.current) / 360);
      if (t !== turns.current) {
        turns.current = t;
        setSpins((s) => s + 1);
      }
      if (el.current) el.current.style.transform = `rotate(${angle.current}deg)`;
      setSpeed(Math.round(Math.abs(vel.current) * 1000 * (60 / 360)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="spinner-wrap">
      <div
        className="spinner-pad play-surface"
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          const a = centerAngle(e.clientX, e.clientY);
          drag.current = { a, t: performance.now(), last: a };
          vel.current = 0;
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const a = centerAngle(e.clientX, e.clientY);
          let delta = a - d.last;
          if (delta > 180) delta -= 360;
          if (delta < -180) delta += 360;
          const now = performance.now();
          angle.current += delta;
          vel.current = delta / Math.max(8, now - d.t);
          d.last = a;
          d.t = now;
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          drag.current = null;
          const max = reducedMotion() ? 0.4 : 2.4;
          vel.current = Math.max(-max, Math.min(max, vel.current * 1.4));
          if (Math.abs(vel.current) > 0.2) {
            haptic(10);
            click(sound, 0.7);
          }
        }}
        onPointerCancel={() => (drag.current = null)}
      >
        <div className="spinner" ref={el} aria-hidden="true">
          {[0, 120, 240].map((r) => (
            <span key={r} className="spinner-arm" style={{ transform: `rotate(${r}deg) translateY(-88%)` }}>
              <i />
            </span>
          ))}
          <span className="spinner-hub" />
        </div>
      </div>
      <div className="play-foot">
        <span className="play-count">
          {spins} {spins === 1 ? 'turn' : 'turns'}
          {speed > 0 ? ` · ${speed} rpm` : ''}
        </span>
      </div>
    </div>
  );
}
