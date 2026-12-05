import { useEffect, useState } from 'react';

/** The line runs across the waking day: empty at 6 AM, full at midnight. */
const DAY_START = 6 * 60;
const DAY_END = 24 * 60;

function dayProgress(d: Date) {
  const minutes = d.getHours() * 60 + d.getMinutes();
  return Math.min(1, Math.max(0, (minutes - DAY_START) / (DAY_END - DAY_START)));
}

/** The current time, refreshed on each new minute and whenever the app comes back to the foreground. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, 60_000 - (Date.now() % 60_000) + 50);
    };
    schedule();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      setNow(new Date());
      schedule();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}

/** The hairline under every page title that fills with the accent color as the day goes. */
export function DayLine() {
  const now = useNow();
  const pct = `${(dayProgress(now) * 100).toFixed(2)}%`;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return (
    <div className="day-line">
      <div className="day-track" aria-hidden="true">
        <div className="day-fill" style={{ width: pct }} />
        <div className="day-dot" style={{ left: pct }} />
      </div>
      <time className="day-time" dateTime={`${hh}:${mm}`}>
        {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
      </time>
    </div>
  );
}
