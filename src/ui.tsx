import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Item } from './api';
import type { CaptureKind } from './components/Capture';

type UI = {
  /** A short message; with an action (like Undo) it stays a little longer. */
  toast: (msg: string, action?: { label: string; run: () => void }) => void;
  openItem: (item: Item) => void;
  openCapture: (kind?: CaptureKind) => void;
  openPalette: () => void;
};

const Ctx = createContext<UI>(null as unknown as UI);
export const useUI = () => useContext(Ctx);

export function UIProvider({
  children,
  onOpenItem,
  onOpenCapture,
  onOpenPalette,
}: {
  children: ReactNode;
  onOpenItem: (i: Item) => void;
  onOpenCapture: (kind?: CaptureKind) => void;
  onOpenPalette: () => void;
}) {
  const [msg, setMsg] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  /** The last thing that can be undone, for Ctrl+Z (or ⌘Z) until something else replaces it. */
  const lastUndo = useRef<{ label: string; run: () => void } | null>(null);
  const [held, setHeld] = useState(false);
  const toast = useCallback((text: string, action?: { label: string; run: () => void }) => {
    setMsg({ text, action });
    lastUndo.current = action?.label === 'Undo' ? action : null;
    window.clearTimeout(timer.current);
    // An Undo stays up long enough to read and reach (12s); plain notes are brief.
    timer.current = window.setTimeout(() => setMsg(null), action ? 12000 : 2600);
  }, []);
  // While you hover or tab onto it, it waits for you.
  useEffect(() => {
    if (!held || !msg) return;
    window.clearTimeout(timer.current);
    return () => {
      timer.current = window.setTimeout(() => setMsg(null), 4000);
    };
  }, [held, msg]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
      const el = e.target as HTMLElement;
      // Typing keeps its own undo.
      if (/input|textarea|select/i.test(el.tagName) || el.isContentEditable) return;
      const u = lastUndo.current;
      if (!u) return;
      e.preventDefault();
      lastUndo.current = null;
      u.run();
      setMsg({ text: 'Undone' });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setMsg(null), 2000);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // A change from earlier (maybe before the app was closed) that the server wouldn't take.
  useEffect(() => {
    const failed = () => {
      toast('That didn’t save. Try again in a moment.');
    };
    window.addEventListener('dmb:save-failed', failed);
    return () => window.removeEventListener('dmb:save-failed', failed);
  }, [toast]);
  return (
    <Ctx.Provider value={{ toast, openItem: onOpenItem, openCapture: onOpenCapture, openPalette: onOpenPalette }}>
      {children}
      {msg && (
        <div className="toast" role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
          {msg.text}
          {msg.action && (
            <button
              className="toast-action"
              onClick={() => {
                msg.action!.run();
                if (lastUndo.current === msg.action) lastUndo.current = null;
                setMsg(null);
              }}
            >
              {msg.action.label}
            </button>
          )}
        </div>
      )}
    </Ctx.Provider>
  );
}

/** Close on Escape and on clicks outside `ref`. */
export function useDismiss(open: boolean, close: () => void, ref?: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onDown = (e: MouseEvent) => {
      if (ref?.current && !ref.current.contains(e.target as Node)) close();
    };
    window.addEventListener('keydown', onKey);
    if (ref) window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open, close, ref]);
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

export function useIsMobile() {
  const q = '(max-width: 819px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}
