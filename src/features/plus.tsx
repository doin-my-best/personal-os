import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './plus.css';
import { getPrefs } from '../lib/prefs';
import { useNavigate } from 'react-router-dom';
import { type AreaInfo } from '../api';
import { useAreas } from '../areas';
import { Icon, type IconName } from '../components/Icon';

/**
 * Creating things: pick what (Task, Event, Note, Person), then where (an area, or none).
 * On a phone the choices open as rings around the + button; on desktop, as a small menu.
 */

export type NewThing = 'task' | 'event' | 'note' | 'person';
export type NewChoice = { thing: NewThing; area: string | null };

export const THINGS: {
  thing: NewThing;
  label: string;
  icon: IconName;
  key: string;
}[] = [
  { thing: 'task', label: 'Task', icon: 'tasks', key: 't' },
  { thing: 'event', label: 'Event', icon: 'calendar', key: 'e' },
  { thing: 'note', label: 'Note', icon: 'notes', key: 'n' },
  { thing: 'person', label: 'Person', icon: 'user', key: 'p' },
];

/** Everything goes straight to its add sheet now, and the area is picked there, with the other details. */
const needsArea = (_t: NewThing) => false;
const thingOf = (t: NewThing) => THINGS.find((x) => x.thing === t)!;
const buzz = () => {
  try {
    navigator.vibrate?.(8);
  } catch {}
};

/** Turns a choice into the right next screen. Tasks and notes open the add sheet, which the caller owns. */
export function useChoose(openSheet: (kind: 'task' | 'note', area: string | null) => void) {
  const nav = useNavigate();
  return useCallback(
    ({ thing, area }: NewChoice) => {
      // On an area's own page, new things start in that area.
      const here = area ?? (/\/tasks\/([^/]+)$/.exec(location.pathname)?.[1] ?? null);
      const inArea = (here && !['view', 'all'].includes(here) ? decodeURIComponent(here) : null) || getPrefs().defaultArea || null;
      const q = inArea ? `area=${encodeURIComponent(inArea)}` : '';
      if (thing === 'task' || thing === 'note') openSheet(thing, inArea);
      else if (thing === 'event') nav(`/calendar?new=1${q ? `&${q}` : ''}`);
      else nav(`/people?new=1${q ? `&${q}` : ''}`);
    },
    [nav, openSheet],
  );
}

/* ---------- phone: rings around the + button ---------- */

type Spot = { x: number; y: number };
/** Points on an arc above the center, from `from` to `to` degrees (0 is right, 90 straight up). */
function arc(n: number, r: number, from: number, to: number): Spot[] {
  if (n === 1) return [{ x: 0, y: -r }];
  return Array.from({ length: n }, (_, i) => {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    return { x: Math.round(Math.cos(a) * r), y: -Math.round(Math.sin(a) * r) };
  });
}
const OBJECT_R = 112;
const INNER_R = 108;
const OUTER_R = 196;
/** Up to five areas on the inner ring, the rest on the outer one, kept clear of the screen edges. */
function areaSpots(n: number): { spots: Spot[]; rings: number[] } {
  const inner = Math.min(n, 5);
  const outer = n - inner;
  const spots = [...arc(inner, INNER_R, 168, 12), ...arc(outer, OUTER_R, 138, 42)];
  return { spots, rings: outer ? [INNER_R, OUTER_R] : [INNER_R] };
}

type Stage = { step: 'what' } | { step: 'where'; thing: NewThing };

/** The phone tab bar's + button. Tap to open the rings, or press, slide, and let go in one motion. */
export function PlusButton({ onChoose }: { onChoose: (c: NewChoice) => void }) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>({ step: 'what' });
  const [hot, setHot] = useState<string | null>(null);
  const [center, setCenter] = useState<Spot>({ x: 0, y: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  // On touch, the tap that opens the rings also sends a click to whatever is now under the finger (the center).
  const openedAt = useRef(0);
  const { areas } = useAreas();

  const close = useCallback(() => {
    setOpen(false);
    setHot(null);
    drag.current = null;
  }, []);
  const choose = useCallback(
    (c: NewChoice) => {
      buzz();
      close();
      onChoose(c);
    },
    [close, onChoose],
  );
  const pickThing = useCallback(
    (t: NewThing) => {
      if (!needsArea(t)) return choose({ thing: t, area: null });
      buzz();
      setStage({ step: 'where', thing: t });
    },
    [choose],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  const begin = () => {
    const r = btn.current!.getBoundingClientRect();
    setCenter({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    setStage({ step: 'what' });
    setHot(null);
    setOpen(true);
    openedAt.current = Date.now();
  };

  /** What's under the finger: an element marked with data-ring. */
  const targetAt = (x: number, y: number) =>
    (document.elementFromPoint(x, y)?.closest('[data-ring]') as HTMLElement | null)?.dataset.ring ?? null;

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    btn.current?.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    };
    begin();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12) return;
    d.moved = true;
    const t = targetAt(e.clientX, e.clientY);
    if (t !== hot) {
      setHot(t);
      if (t && t !== 'center') buzz();
    }
    // Sliding over an object moves straight on to its areas.
    if (stage.step === 'what' && t?.startsWith('thing:')) {
      const thing = t.slice(6) as NewThing;
      if (needsArea(thing)) setStage({ step: 'where', thing });
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || !d.moved) return; // a tap: the rings stay open for tapping
    const t = targetAt(e.clientX, e.clientY);
    setHot(null);
    if (stage.step === 'what') {
      if (t?.startsWith('thing:')) pickThing(t.slice(6) as NewThing);
      else if (t === 'center') close();
    } else if (t?.startsWith('area:')) choose({ thing: stage.thing, area: t.slice(5) });
    else if (t === 'center') choose({ thing: stage.thing, area: null });
    else if (t?.startsWith('thing:') && !needsArea(t.slice(6) as NewThing)) pickThing(t.slice(6) as NewThing);
  };

  return (
    <>
      <button
        ref={btn}
        className="tab-add"
        aria-label="Add a task, event, note, or person"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            begin();
          }
        }}
      >
        <Icon name="plus" size={22} stroke={2} />
      </button>
      {open &&
        createPortal(
        <Rings
          center={center}
          stage={stage}
          hot={hot}
          areas={areas}
          onThing={pickThing}
          onArea={(area) => stage.step === 'where' && choose({ thing: stage.thing, area })}
          onCenter={() => {
            if (Date.now() - openedAt.current < 450) return;
            if (stage.step === 'where') choose({ thing: stage.thing, area: null });
            else close();
          }}
          onClose={() => Date.now() - openedAt.current > 450 && close()}
        />,
          document.body,
        )}
    </>
  );
}

function Rings({
  center,
  stage,
  hot,
  areas,
  onThing,
  onArea,
  onCenter,
  onClose,
}: {
  center: Spot;
  stage: Stage;
  hot: string | null;
  areas: AreaInfo[];
  onThing: (t: NewThing) => void;
  onArea: (id: string) => void;
  onCenter: () => void;
  onClose: () => void;
}) {
  const where = stage.step === 'where';
  const list = areas.slice(0, 10);
  const { spots, rings } = where ? areaSpots(list.length) : { spots: arc(4, OBJECT_R, 162, 18), rings: [OBJECT_R] };
  // Keep every item, label included, at least 44px in from the screen edges.
  const edge = 44;
  const fit = (s: Spot) => ({ x: Math.max(edge - center.x, Math.min(window.innerWidth - edge - center.x, s.x)), y: s.y });
  const pos = (s: Spot, i: number) => {
    const f = fit(s);
    return { '--x': `${f.x}px`, '--y': `${f.y}px`, '--i': i } as CSSProperties;
  };
  const thing = where ? thingOf(stage.thing) : null;
  return (
    <div className="rings" role="dialog" aria-label={where ? `New ${thing!.label.toLowerCase()}: choose an area` : 'Add something'}>
      <div className="rings-scrim" onClick={onClose} />
      <div className="rings-origin" style={{ left: center.x, top: center.y }} key={stage.step === 'where' ? stage.thing : 'what'}>
        {rings.map((r) => (
          <span key={r} className="ring-guide" style={{ width: r * 2, height: r * 2 }} aria-hidden />
        ))}
        {where
          ? list.map((a, i) => (
              <button
                key={a.id}
                type="button"
                data-ring={`area:${a.id}`}
                className={`ring-item ring-area${hot === `area:${a.id}` ? ' hot' : ''}`}
                style={{ ...pos(spots[i], i), '--area': a.color } as CSSProperties}
                onClick={() => onArea(a.id)}
              >
                <span className="ring-dot">
                  <AreaIcon a={a} />
                </span>
                <span className="ring-label">{a.name}</span>
              </button>
            ))
          : THINGS.map((t, i) => (
              <button
                key={t.thing}
                type="button"
                data-ring={`thing:${t.thing}`}
                className={`ring-item ring-thing${hot === `thing:${t.thing}` ? ' hot' : ''}`}
                style={pos(spots[i], i)}
                onClick={() => onThing(t.thing)}
              >
                <span className="ring-dot">
                  <Icon name={t.icon} size={22} />
                </span>
                <span className="ring-label">{t.label}</span>
              </button>
            ))}
        <button
          type="button"
          data-ring="center"
          className={`ring-center${hot === 'center' ? ' hot' : ''}${where ? ' picked' : ''}`}
          onClick={onCenter}
          aria-label={where ? `New ${thing!.label.toLowerCase()} with no area` : 'Close'}
        >
          <Icon name={where ? thing!.icon : 'x'} size={22} stroke={2} />
          {where && <span className="ring-center-label">No area</span>}
        </button>
      </div>
    </div>
  );
}

function AreaIcon({ a, size = 20 }: { a: AreaInfo; size?: number }) {
  const areas = useAreas();
  return <Icon name={areas.icon(a.id)} size={size} />;
}

/* ---------- desktop: a small menu from the New button or N ---------- */

/** Keys: A, E, N, or P for what; 1 to 9 and 0 for an area; Enter for no area; Backspace to go back; Esc to close. */
export function NewMenu({ onChoose, onClose }: { onChoose: (c: NewChoice) => void; onClose: () => void }) {
  const [thing, setThing] = useState<NewThing | null>(null);
  const { areas } = useAreas();
  const list = areas.slice(0, 10);
  const panel = useRef<HTMLDivElement>(null);

  const pick = useCallback(
    (t: NewThing) => {
      if (needsArea(t)) setThing(t);
      else {
        onClose();
        onChoose({ thing: t, area: null });
      }
    },
    [onChoose, onClose],
  );
  const done = useCallback(
    (area: string | null) => {
      if (!thing) return;
      onClose();
      onChoose({ thing, area });
    },
    [thing, onChoose, onClose],
  );

  useEffect(() => {
    panel.current?.focus();
  }, [thing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        e.preventDefault();
        onClose();
      } else if (!thing) {
        const t = THINGS.find((x) => x.key === k);
        if (t) {
          e.preventDefault();
          pick(t.thing);
        }
      } else if (k === 'enter') {
        e.preventDefault();
        done(null);
      } else if (k === 'backspace') {
        e.preventDefault();
        setThing(null);
      } else if (/^[0-9]$/.test(k)) {
        const a = list[k === '0' ? 9 : Number(k) - 1];
        if (a) {
          e.preventDefault();
          done(a.id);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [thing, list, pick, done, onClose]);

  const t = thing ? thingOf(thing) : null;
  return (
    <div className="new-menu-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panel}
        className="new-menu"
        role="dialog"
        aria-label={t ? `New ${t.label.toLowerCase()}: choose an area` : 'New'}
        tabIndex={-1}
      >
        {!t ? (
          <>
            <div className="new-menu-head">New</div>
            {THINGS.map((x) => (
              <button key={x.thing} type="button" className="new-menu-row" onClick={() => pick(x.thing)}>
                <Icon name={x.icon} size={16} />
                <span className="new-menu-label">{x.label}</span>
                <kbd>{x.key.toUpperCase()}</kbd>
              </button>
            ))}
          </>
        ) : (
          <>
            <div className="new-menu-head">
              <button type="button" className="new-menu-back" onClick={() => setThing(null)} aria-label="Back">
                <Icon name="back" size={14} />
              </button>
              New {t.label.toLowerCase()} in
            </div>
            {list.map((a, i) => (
              <button
                key={a.id}
                type="button"
                className="new-menu-row"
                style={{ '--area': a.color } as CSSProperties}
                onClick={() => done(a.id)}
              >
                <span className="new-menu-area">
                  <AreaIcon a={a} size={15} />
                </span>
                <span className="new-menu-label">{a.name}</span>
                <kbd>{i === 9 ? 0 : i + 1}</kbd>
              </button>
            ))}
            <button type="button" className="new-menu-row" onClick={() => done(null)}>
              <span className="new-menu-area none" />
              <span className="new-menu-label">No area</span>
              <kbd>↵</kbd>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
