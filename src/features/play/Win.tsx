import { useEffect, useRef } from 'react';

/**
 * The "you did it" card that settles over a finished puzzle: a short title, a warm line with the move
 * count, and one button to go again. It waits a beat so the board's own celebration plays first.
 */
export function Win({ title, line, action, onAction, delay = 650 }: { title: string; line: string; action: string; onAction: () => void; delay?: number }) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => btn.current?.focus({ preventScroll: true }), delay + 50);
    return () => clearTimeout(t);
  }, [delay]);
  return (
    <div className="play-win" role="status" style={{ animationDelay: `${delay}ms` }}>
      <div className="play-win-card" style={{ animationDelay: `${delay}ms` }}>
        <svg className="play-win-spark" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z" fill="currentColor" />
          <path d="M19 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill="currentColor" opacity=".6" />
        </svg>
        <strong>{title}</strong>
        <span>{line}</span>
        <button ref={btn} type="button" className="btn primary" onClick={onAction}>
          {action}
        </button>
      </div>
    </div>
  );
}
