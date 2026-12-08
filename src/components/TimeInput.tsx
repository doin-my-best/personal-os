import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './time-input.css';

/*
 * A time field that's easy on any device: type it loosely ("3", "330", "3:30p", "15:30", "noon"), or pick from a
 * list in 15-minute steps that opens already scrolled to the current time. On a phone the list is the whole
 * thing (no keyboard). For an end time, pass `from` and the list counts from the start with durations.
 * Values are "HH:MM", 24-hour, like a native time input.
 */

import { duration, formatClock, normalizeClock as normalize, parseClock, toHHMM, toMin } from '../lib/clock';

const STEP = 15;
type Props = {
  value: string;
  onChange: (v: string) => void;
  /** For an end time: the start, so the list begins after it and shows how long. */
  from?: string;
  'aria-label': string;
  className?: string;
  autoFocus?: boolean;
};

export function TimeInput({ value, onChange, from, className, autoFocus, ...rest }: Props) {
  const label = rest['aria-label'];
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(formatClock(value));
  const [hi, setHi] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

  useEffect(() => {
    if (!open) setText(formatClock(value));
  }, [value, open]);

  // Every 15 minutes through the day, or (for an end time) from just after the start, for the next 24 hours.
  const options = useMemo(() => {
    const out: { v: string; label: string; note?: string }[] = [];
    if (from) {
      const f = toMin(from);
      for (let d = STEP; d < 24 * 60; d += STEP) {
        const v = toHHMM(f + d);
        out.push({ v, label: formatClock(v), note: duration(d) });
      }
    } else for (let m = 0; m < 24 * 60; m += STEP) out.push({ v: toHHMM(m), label: formatClock(toHHMM(m)) });
    return out;
  }, [from]);

  // The option to land on: the current value, or the nearest one to it.
  const nearest = useMemo(() => {
    if (!value) return options.findIndex((o) => o.v === '09:00');
    const want = toMin(value);
    let best = 0;
    let bestD = Infinity;
    options.forEach((o, i) => {
      const d = Math.abs(toMin(o.v) - want);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }, [options, value]);

  const place = () => {
    const r = input.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const up = below < 240 && r.top > below;
    setPos({ left: r.left, top: up ? r.top - 6 : r.bottom + 6, width: Math.max(r.width, from ? 190 : 140), up });
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    setHi(nearest);
    const onMove = () => place();
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Open scrolled so the chosen time sits in the middle of the list.
  useLayoutEffect(() => {
    if (!open || !pos || hi < 0) return;
    const el = list.current?.children[hi] as HTMLElement | undefined;
    const ul = list.current;
    if (el && ul) ul.scrollTop = el.offsetTop - ul.clientHeight / 2 + el.offsetHeight / 2;
    // Only on open: after that, scrolling is the person's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, !!pos]);

  // A tap anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (input.current?.contains(t) || list.current?.contains(t)) return;
      commit(text);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, text]);

  const close = () => {
    setOpen(false);
    setPos(null);
  };
  const pick = (v: string) => {
    close();
    setText(formatClock(v));
    if (v !== value) onChange(v);
  };
  function commit(raw: string) {
    const v = parseClock(normalize(raw));
    if (v) pick(v);
    else {
      setText(formatClock(value));
      close();
    }
  }

  const typed = (raw: string) => {
    setText(raw);
    const v = parseClock(normalize(raw));
    if (!v) return;
    const i = options.findIndex((o) => o.v === v);
    const want = toMin(v);
    const at = i >= 0 ? i : options.findIndex((o) => toMin(o.v) >= want);
    if (at >= 0) {
      setHi(at);
      const el = list.current?.children[at] as HTMLElement | undefined;
      el?.scrollIntoView({ block: 'nearest' });
    }
  };

  return (
    <>
      <input
        ref={input}
        className={`input time-input${className ? ` ${className}` : ''}`}
        aria-label={label}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        inputMode="text"
        autoComplete="off"
        readOnly={coarse}
        autoFocus={autoFocus}
        value={text}
        placeholder="Time"
        onFocus={(e) => {
          setOpen(true);
          if (!coarse) e.currentTarget.select();
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => typed(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            const n = Math.max(0, Math.min(options.length - 1, (hi < 0 ? nearest : hi) + (e.key === 'ArrowDown' ? 1 : -1)));
            setHi(n);
            setText(options[n].label);
            (list.current?.children[n] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
          } else if (e.key === 'Enter') {
            e.preventDefault();
            commit(text);
            input.current?.blur();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setText(formatClock(value));
            close();
            input.current?.blur();
          } else if (e.key === 'Tab') commit(text);
        }}
      />
      {open &&
        pos &&
        createPortal(
          <ul
            ref={list}
            className={`time-list${pos.up ? ' up' : ''}`}
            role="listbox"
            aria-label={label}
            style={{ left: pos.left, top: pos.top, minWidth: pos.width }}
            onPointerDown={(e) => {
              // Keep the field focused on a computer, so a pick doesn't count as leaving it.
              if (!coarse) e.preventDefault();
            }}
          >
            {options.map((o, i) => (
              <li key={o.v} role="option" aria-selected={o.v === value}>
                <button type="button" className={`${i === hi ? 'hi' : ''}${o.v === value ? ' on' : ''}`} onClick={() => pick(o.v)}>
                  <span>{o.label}</span>
                  {o.note && <span className="time-note">{o.note}</span>}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
}
