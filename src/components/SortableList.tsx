import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import './sortable.css';

/*
 * A list you reorder by dragging a grip. Only the grip starts a drag, so scrolling the page still works.
 * Touch and mouse both work through pointer events. While dragging, the row lifts and the others slide
 * aside to show where it will land; the page scrolls when you drag near its top or bottom edge.
 * Keyboard: focus a grip, Space or Enter picks the row up, the arrows move it, Space or Enter drops it,
 * and Escape puts it back. A live region says what happened, for screen readers.
 */

type Props<T> = {
  items: T[];
  keyOf: (item: T) => string;
  /** The name read out for a row, like "Work". */
  labelOf: (item: T) => string;
  /** Called with the new order when a drag or keyboard move is dropped. */
  onReorder: (next: T[]) => void;
  /** Draw one row. Put `grip` where the handle belongs, usually first. */
  render: (item: T, grip: ReactNode, state: { dragging: boolean }) => ReactNode;
  className?: string;
  /** Applied to each row's <li>. */
  itemClassName?: string | ((item: T) => string);
  itemStyle?: (item: T) => React.CSSProperties | undefined;
};

const EDGE = 64; // px from the top or bottom of the screen where dragging starts to scroll
const tick = () => {
  try {
    navigator.vibrate?.(5);
  } catch {
    /* not supported */
  }
};

type Drag = {
  from: number;
  to: number;
  pointer: number;
  startY: number;
  startScroll: number;
  y: number;
  tops: number[];
  heights: number[];
  shift: number;
  raf: number;
};

export function SortableList<T>({ items, keyOf, labelOf, onReorder, render, className = '', itemClassName, itemStyle }: Props<T>) {
  const [order, setOrder] = useState(items);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [kbd, setKbd] = useState<{ key: string; before: T[] } | null>(null);
  const [say, setSay] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const drag = useRef<Drag | null>(null);
  const grips = useRef(new Map<string, HTMLButtonElement>());
  const refocus = useRef<string | null>(null);

  // Follow the saved order, except while a row is in hand.
  useEffect(() => {
    if (!drag.current && !kbd) setOrder(items);
  }, [items, kbd]);

  // Keep focus on the grip of the row being moved with the keyboard.
  useLayoutEffect(() => {
    if (refocus.current) {
      grips.current.get(refocus.current)?.focus();
      refocus.current = null;
    }
  });

  const rows = () => Array.from(list.current?.children ?? []).filter((n): n is HTMLElement => n instanceof HTMLElement && n.dataset.sortKey !== undefined);

  const paint = () => {
    const d = drag.current;
    if (!d) return;
    const els = rows();
    const dy = d.y - d.startY + (window.scrollY - d.startScroll);
    // Where the lifted row's middle is now, and which slot that falls in.
    const mid = d.tops[d.from] + d.heights[d.from] / 2 + dy;
    let to = d.from;
    for (let i = 0; i < els.length; i++) {
      const m = d.tops[i] + d.heights[i] / 2;
      if (i > d.from && mid > m) to = i;
      if (i < d.from && mid < m && to >= d.from) to = i;
    }
    if (to !== d.to) {
      d.to = to;
      tick();
    }
    els.forEach((el, i) => {
      if (i === d.from) {
        el.style.transform = `translateY(${dy}px)`;
        return;
      }
      let y = 0;
      if (d.from < d.to && i > d.from && i <= d.to) y = -d.shift;
      if (d.to < d.from && i >= d.to && i < d.from) y = d.shift;
      el.style.transform = y ? `translateY(${y}px)` : '';
    });
  };

  // Scroll the page while the pointer sits near its top or bottom edge.
  const autoScroll = () => {
    const d = drag.current;
    if (!d) return;
    const h = window.innerHeight;
    const speed = d.y < EDGE ? -Math.ceil((EDGE - d.y) / 6) : d.y > h - EDGE ? Math.ceil((d.y - (h - EDGE)) / 6) : 0;
    if (speed) {
      window.scrollBy(0, speed);
      paint();
    }
    d.raf = requestAnimationFrame(autoScroll);
  };

  const finish = (commit: boolean) => {
    const d = drag.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    drag.current = null;
    for (const el of rows()) el.style.transform = '';
    setDragKey(null);
    if (commit && d.to !== d.from) {
      const next = [...order];
      const [m] = next.splice(d.from, 1);
      next.splice(d.to, 0, m);
      setOrder(next);
      onReorder(next);
      setSay(`${labelOf(m)} moved to position ${d.to + 1} of ${next.length}.`);
    }
  };

  const down = (e: React.PointerEvent<HTMLButtonElement>, i: number) => {
    if (kbd || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const els = rows();
    const tops = els.map((el) => el.getBoundingClientRect().top);
    const heights = els.map((el) => el.getBoundingClientRect().height);
    const gap = els.length > 1 ? Math.max(0, (i < els.length - 1 ? tops[i + 1] - tops[i] : tops[i] - tops[i - 1]) - heights[i]) : 0;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      from: i,
      to: i,
      pointer: e.pointerId,
      startY: e.clientY,
      startScroll: window.scrollY,
      y: e.clientY,
      tops,
      heights,
      shift: heights[i] + gap,
      raf: 0,
    };
    drag.current.raf = requestAnimationFrame(autoScroll);
    setDragKey(keyOf(order[i]));
    tick();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    d.y = e.clientY;
    paint();
  };

  // Stop any drag left open if the list goes away.
  useEffect(() => () => finish(false), []);

  const key = (e: React.KeyboardEvent, i: number) => {
    const item = order[i];
    const k = keyOf(item);
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!kbd) {
        setKbd({ key: k, before: order });
        setSay(`${labelOf(item)} picked up. Use the arrow keys to move it, Space to drop, or Escape to cancel.`);
      } else {
        setKbd(null);
        const changed = kbd.before.map(keyOf).join() !== order.map(keyOf).join();
        if (changed) onReorder(order);
        setSay(`${labelOf(item)} dropped at position ${i + 1} of ${order.length}.`);
      }
      return;
    }
    if (!kbd) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOrder(kbd.before);
      setKbd(null);
      refocus.current = k;
      setSay(`Move canceled. ${labelOf(item)} is back where it was.`);
      return;
    }
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    const to = i + by;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(i, 1);
    next.splice(to, 0, item);
    setOrder(next);
    refocus.current = k;
    tick();
    setSay(`${labelOf(item)}, position ${to + 1} of ${next.length}.`);
  };

  return (
    <>
      <ul ref={list} className={`sortable ${className}${dragKey ? ' sorting' : ''}`}>
        {order.map((item, i) => {
          const k = keyOf(item);
          const dragging = dragKey === k || kbd?.key === k;
          const grip = (
            <button
              type="button"
              className="sort-grip"
              ref={(el) => {
                if (el) grips.current.set(k, el);
                else grips.current.delete(k);
              }}
              aria-label={`Reorder ${labelOf(item)}`}
              aria-pressed={kbd?.key === k}
              aria-describedby="sortable-help"
              title="Drag to reorder"
              onPointerDown={(e) => down(e, i)}
              onPointerMove={move}
              onPointerUp={() => finish(true)}
              onPointerCancel={() => finish(false)}
              onLostPointerCapture={() => drag.current && finish(true)}
              onKeyDown={(e) => key(e, i)}
              onBlur={() => {
                if (kbd?.key === k && !refocus.current) {
                  setKbd(null);
                  if (kbd.before.map(keyOf).join() !== order.map(keyOf).join()) onReorder(order);
                }
              }}
            >
              <Icon name="grip" size={18} />
            </button>
          );
          const extra = typeof itemClassName === 'function' ? itemClassName(item) : (itemClassName ?? '');
          return (
            <li key={k} data-sort-key={k} className={`sort-item ${extra}${dragging ? ' lifted' : ''}`} style={itemStyle?.(item)}>
              {render(item, grip, { dragging })}
            </li>
          );
        })}
      </ul>
      <span id="sortable-help" className="sr-only">
        Drag the handle, or press Space and use the arrow keys, to reorder.
      </span>
      <span className="sr-only" aria-live="assertive">
        {say}
      </span>
    </>
  );
}
