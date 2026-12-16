import { reducedMotion } from '../lib/prefs';
import { type ReactNode, useEffect, useRef, useState } from 'react';

/*
 * Touch gestures for task rows, with pointer events and no libraries.
 * - SwipeRow: swipe right to complete; swipe left for Tomorrow, further left for Pick a date.
 *   Touch only; the direction is decided after 10px so vertical scrolling keeps working.
 * - ReorderList: drag to reorder. Desktop uses a handle that shows on hover; on a phone,
 *   press and hold about 350ms, then drag. Holding still then moving is a drag; a quick
 *   sideways move is a swipe.
 */

const DECIDE = 10; // px before deciding swipe vs scroll
const DONE_AT = 84; // px right to complete
const TOMORROW_AT = 84; // px left for Tomorrow
const PICK_AT = 170; // px left for Pick a date
const HOLD_MS = 350;


/** Swallow the click that follows a gesture, so the row doesn't also open. */
function swallowNextClick(el: HTMLElement) {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  el.addEventListener('click', stop, { capture: true, once: true });
  window.setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 400);
}

const ICON = {
  check: 'M20 6 9 17l-5-5',
  sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  cal: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
};
const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

export function SwipeRow({
  children,
  disabled,
  onDone,
  onTomorrow,
  onPick,
}: {
  children: ReactNode;
  disabled?: boolean;
  onDone: () => void;
  onTomorrow: () => void;
  onPick: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  const [animating, setAnimating] = useState(false);
  const g = useRef<{ id: number; x: number; y: number; t: number; mode: 'undecided' | 'swipe' | 'scroll' | 'held' } | null>(null);

  const last = useRef(0); // the last offset, so the layer underneath stays while the row slides back
  if (dx !== 0) last.current = dx;
  const shown = dx !== 0 ? dx : animating ? last.current : 0;

  const reset = () => {
    setAnimating(!reducedMotion());
    setDx(0);
  };

  return (
    <div className={`swipe${shown !== 0 ? ' active' : ''}`}>
      {shown !== 0 && (
        <div className={`swipe-under ${shown > 0 ? 'right' : shown <= -PICK_AT ? 'pick' : 'left'}`} aria-hidden="true">
          {shown > 0 ? (
            <span className={`swipe-label${shown >= DONE_AT ? ' armed' : ''}`}>
              <Glyph d={ICON.check} /> Done
            </span>
          ) : (
            <span className={`swipe-label end${-shown >= TOMORROW_AT ? ' armed' : ''}`}>
              {shown <= -PICK_AT ? (
                <>
                  <Glyph d={ICON.cal} /> Pick a date
                </>
              ) : (
                <>
                  <Glyph d={ICON.sun} /> Tomorrow
                </>
              )}
            </span>
          )}
        </div>
      )}
      <div
        ref={ref}
        className={`swipe-front${animating ? ' settle' : ''}`}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
        onTransitionEnd={() => setAnimating(false)}
        onPointerDown={(e) => {
          if (disabled || e.pointerType !== 'touch') return;
          g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, mode: 'undecided' };
        }}
        onPointerMove={(e) => {
          const s = g.current;
          if (!s || s.id !== e.pointerId || s.mode === 'scroll' || s.mode === 'held') return;
          const mx = e.clientX - s.x;
          const my = e.clientY - s.y;
          if (s.mode === 'undecided') {
            if (Math.abs(mx) < DECIDE && Math.abs(my) < DECIDE) return;
            // Held still first (a long-press drag), or a drag is already underway: not a swipe.
            if (e.timeStamp - s.t >= HOLD_MS - 50 || ref.current?.closest('.reorder.dragging')) {
              s.mode = 'held';
              return;
            }
            if (Math.abs(my) >= Math.abs(mx)) {
              s.mode = 'scroll';
              return;
            }
            s.mode = 'swipe';
            ref.current?.setPointerCapture(e.pointerId);
          }
          setAnimating(false);
          // Resist a little past the furthest action.
          setDx(mx > 0 ? Math.min(mx, DONE_AT * 1.6) : Math.max(mx, -PICK_AT * 1.25));
        }}
        onPointerUp={() => {
          const s = g.current;
          g.current = null;
          if (!s || s.mode !== 'swipe') return;
          if (ref.current) swallowNextClick(ref.current);
          const x = dx;
          reset();
          if (x >= DONE_AT) onDone();
          else if (x <= -PICK_AT) onPick();
          else if (x <= -TOMORROW_AT) onTomorrow();
        }}
        onPointerCancel={() => {
          g.current = null;
          reset();
        }}
      >
        {children}
      </div>
    </div>
  );
}

/* ---------- Drag to reorder ---------- */

type DragState = {
  id: string;
  pointerId: number;
  from: number;
  to: number;
  startY: number;
  startScroll: number;
  y: number;
  /** Top and height of each row (document coordinates) when the drag began. */
  slots: { top: number; height: number }[];
};

/**
 * A list whose rows can be dragged into a new order. `renderRow` gets a `handle` element to place
 * in the row (desktop) and `holdProps` to spread on the row (phone long-press).
 */
export function ReorderList<T extends { id: string }>({
  items,
  onReorder,
  renderRow,
}: {
  items: T[];
  onReorder: (ids: string[]) => void;
  renderRow: (item: T, drag: { handle: ReactNode; holdProps: React.HTMLAttributes<HTMLElement>; dragging: boolean }) => ReactNode;
}) {
  const [order, setOrder] = useState(items);
  const orderRef = useRef(order);
  orderRef.current = order;
  const [drag, setDrag] = useState<DragState | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;
  const stopScroll = useRef<(() => void) | null>(null);
  const hold = useRef<{ timer: number; x: number; y: number; id: string; pointerId: number; release: () => void } | null>(null);

  // A fresh list from the server wins, unless a drag is underway. If the row being dragged is gone (checked
  // off, deleted), the drag ends.
  useEffect(() => {
    const d = dragRef.current;
    if (d && !items.some((i) => i.id === d.id)) {
      stopScroll.current?.();
      setDrag(null);
      setOrder(items);
      return;
    }
    if (!d) setOrder(items);
  }, [items]);

  const begin = (id: string, pointerId: number, clientY: number) => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const slots = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return { top: b.top + window.scrollY, height: b.height };
    });
    const from = order.findIndex((o) => o.id === id);
    stopScroll.current?.();
    const since = Date.now();
    // Holds the page still under a dragging finger. It also lets go by itself if the drag somehow isn't
    // happening anymore (the list left the page, or no drag a moment later), so scrolling can't stay stuck.
    const block = (e: TouchEvent) => {
      if (!listRef.current?.isConnected || (!dragRef.current && Date.now() - since > 500)) {
        document.removeEventListener('touchmove', block);
        return;
      }
      e.preventDefault();
    };
    document.addEventListener('touchmove', block, { passive: false });
    stopScroll.current = () => {
      document.removeEventListener('touchmove', block);
      stopScroll.current = null;
    };
    setDrag({ id, pointerId, from, to: from, startY: clientY, startScroll: window.scrollY, y: clientY, slots });
    navigator.vibrate?.(8);
  };

  // While dragging: follow the pointer, auto-scroll near the edges, stop the page from scrolling under a finger.
  useEffect(() => {
    if (!drag) return;
    let raf = 0;
    let lastY = drag.y;
    // Where the dragged row would land: count the other rows whose middle is above its middle.
    const targetFor = (clientY: number, d: DragState) => {
      const f = d.slots[d.from];
      const center = clientY + window.scrollY - (d.startY + d.startScroll) + f.top + f.height / 2;
      let to = 0;
      d.slots.forEach((sl, i) => {
        if (i !== d.from && sl.top + sl.height / 2 < center) to++;
      });
      return to;
    };
    const move = (clientY: number) => {
      lastY = clientY;
      setDrag((d) => (d ? { ...d, y: clientY, to: targetFor(clientY, d) } : d));
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return;
      e.preventDefault();
      move(e.clientY);
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return;
      const d = dragRef.current;
      stopScroll.current?.();
      setDrag(null);
      if (!d || d.to === d.from) return;
      const next = [...order];
      const [m] = next.splice(d.from, 1);
      next.splice(d.to, 0, m);
      setOrder(next);
      onReorder(next.map((x) => x.id));
    };
    const tick = () => {
      const edge = 70;
      const h = window.innerHeight;
      const speed = lastY < edge ? -(edge - lastY) / 4 : lastY > h - edge ? (lastY - (h - edge)) / 4 : 0;
      if (speed) {
        window.scrollBy(0, speed);
        move(lastY);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stopScroll.current?.();
    };
    // Re-arm only when a drag starts or stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id, drag?.pointerId]);

  const cancelHold = () => {
    if (hold.current) {
      window.clearTimeout(hold.current.timer);
      hold.current.release();
    }
    hold.current = null;
  };

  // Leaving the page mid-hold or mid-drag must never leave the page unable to scroll.
  useEffect(
    () => () => {
      cancelHold();
      stopScroll.current?.();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const offset = (i: number) => {
    if (!drag) return 0;
    const h = drag.slots[drag.from].height;
    if (i === drag.from) {
      return drag.y + window.scrollY - (drag.startY + drag.startScroll);
    }
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -h;
    if (drag.from > drag.to && i >= drag.to && i < drag.from) return h;
    return 0;
  };

  return (
    <ul ref={listRef} className={`rows reorder${drag ? ' dragging' : ''}`}>
      {order.map((item, i) => {
        const dragging = drag?.id === item.id;
        const handle = (
          <button
            type="button"
            className="drag-handle"
            tabIndex={-1}
            aria-label={`Drag to move ${(item as { title?: string }).title ?? "this"}`}
            onKeyDown={(e) => {
              // The keyboard way to reorder: arrows move it one place, and focus stays with it.
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const at = orderRef.current.findIndex((x) => x.id === item.id);
              const to = e.key === 'ArrowUp' ? at - 1 : at + 1;
              if (to < 0 || to >= orderRef.current.length) return;
              const next = [...orderRef.current];
              const [moved] = next.splice(at, 1);
              next.splice(to, 0, moved);
              setOrder(next);
              onReorder(next.map((x) => x.id));
              const el = e.currentTarget;
              requestAnimationFrame(() => el.focus());
              announce(`Moved to ${to + 1} of ${next.length}`);
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'touch') return;
              e.preventDefault();
              e.stopPropagation();
              begin(item.id, e.pointerId, e.clientY);
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              {[6, 12, 18].map((y) => (
                <g key={y}>
                  <circle cx="9" cy={y} r="1.6" fill="currentColor" />
                  <circle cx="15" cy={y} r="1.6" fill="currentColor" />
                </g>
              ))}
            </svg>
          </button>
        );
        const holdProps: React.HTMLAttributes<HTMLElement> = {
          onPointerDown: (e) => {
            if (e.pointerType !== 'touch' || drag) return;
            cancelHold();
            const target = e.currentTarget as HTMLElement;
            // The finger lifting anywhere ends the hold, even if this row is gone by then (a checked-off task
            // tucks away before the finger is up), so a hold can never turn into a drag nobody is doing.
            const pid = e.pointerId;
            const lift = (ev: PointerEvent) => ev.pointerId === pid && cancelHold();
            window.addEventListener('pointerup', lift, true);
            window.addEventListener('pointercancel', lift, true);
            hold.current = {
              x: e.clientX,
              y: e.clientY,
              id: item.id,
              pointerId: pid,
              release: () => {
                window.removeEventListener('pointerup', lift, true);
                window.removeEventListener('pointercancel', lift, true);
              },
              timer: window.setTimeout(() => {
                const h = hold.current;
                if (!h) return;
                cancelHold();
                // Only start dragging a row that's still here and still under the finger.
                if (!target.isConnected || !orderRef.current.some((o) => o.id === item.id)) return;
                swallowNextClick(target);
                begin(item.id, pid, h.y);
              }, HOLD_MS),
            };
          },
          onPointerMove: (e) => {
            const h = hold.current;
            if (h && h.pointerId === e.pointerId && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) cancelHold();
          },
          onPointerUp: cancelHold,
          onPointerCancel: cancelHold,
          onContextMenu: (e) => {
            // A long press shouldn't also open the phone's menu.
            if (hold.current || drag) e.preventDefault();
          },
        };
        return (
          <li
            key={item.id}
            className={dragging ? 'is-dragging' : undefined}
            style={{
              transform: drag ? `translateY(${offset(i)}px)` : undefined,
              transition: drag && !dragging && !reducedMotion() ? 'transform 0.15s ease' : undefined,
            }}
          >
            {renderRow(item, { handle, holdProps, dragging })}
          </li>
        );
      })}
    </ul>
  );
}

/** A short spoken note for screen readers (a polite live region shared by the app). */
export function announce(text: string) {
  let el = document.getElementById('dmb-announce');
  if (!el) {
    el = document.createElement('div');
    el.id = 'dmb-announce';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.className = 'sr-only';
    document.body.appendChild(el);
  }
  el.textContent = '';
  window.setTimeout(() => (el!.textContent = text), 30);
}
