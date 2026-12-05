import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Item } from './api';
import type { CaptureKind } from './components/Capture';

type UI = {
  toast: (msg: string) => void;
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
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const toast = useCallback((m: string) => {
    setMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), 2200);
  }, []);
  return (
    <Ctx.Provider value={{ toast, openItem: onOpenItem, openCapture: onOpenCapture, openPalette: onOpenPalette }}>
      {children}
      {msg && (
        <div className="toast" role="status">
          {msg}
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
