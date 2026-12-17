import { useEffect, useState } from 'react';
import { DEFAULT_DAY, HALF_HOURS, dayFraction, minutesOf, spanLabel } from '../../settings';
import './dayspan.css';

export { DEFAULT_DAY };

/** The shortest day the line allows, in minutes. */
const MIN_SPAN = 4 * 60;

/**
 * Settings → Appearance → Your day: when the line at the top of every page starts and ends, with a live
 * preview of where right now falls on it.
 */
export function DaySpanSection({
  start,
  end,
  onSave,
}: {
  start: string;
  end: string;
  onSave: (v: { dayStart: string; dayEnd: string }) => void;
}) {
  const [s, setS] = useState(start);
  const [e, setE] = useState(end);
  useEffect(() => {
    setS(start);
    setE(end);
  }, [start, end]);

  // Preview ticks along with the clock.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const save = (ns: string, ne: string) => {
    setS(ns);
    setE(ne);
    if (minutesOf(ne) - minutesOf(ns) >= MIN_SPAN && (ns !== start || ne !== end)) onSave({ dayStart: ns, dayEnd: ne });
  };

  // Keep the choices valid: the end stays at least 4 hours after the start.
  const startChoices = HALF_HOURS.filter((t) => minutesOf(t) <= 1440 - MIN_SPAN);
  const endChoices = HALF_HOURS.filter((t) => minutesOf(t) >= minutesOf(s) + MIN_SPAN);
  const onStart = (ns: string) => {
    const ne = minutesOf(e) - minutesOf(ns) < MIN_SPAN ? HALF_HOURS.find((t) => minutesOf(t) >= minutesOf(ns) + MIN_SPAN) ?? '24:00' : e;
    save(ns, ne);
  };

  const at = dayFraction(now, minutesOf(s), minutesOf(e));
  const pct = `${(at * 100).toFixed(2)}%`;
  const hours = (minutesOf(e) - minutesOf(s)) / 60;

  return (
    <section className="section" id="your-day" style={{ gap: 10 }}>
      <h2 className="h2">Your day</h2>
      <p className="small muted">The line at the top of every page runs from when your day starts to when it ends.</p>
      <div className="dayspan-pickers">
        <label className="dayspan-field">
          <span className="small muted">Day starts</span>
          <select className="select" value={s} onChange={(ev) => onStart(ev.target.value)}>
            {startChoices.map((t) => (
              <option key={t} value={t}>
                {spanLabel(t)}
              </option>
            ))}
          </select>
        </label>
        <label className="dayspan-field">
          <span className="small muted">Day ends</span>
          <select className="select" value={e} onChange={(ev) => save(s, ev.target.value)}>
            {endChoices.map((t) => (
              <option key={t} value={t}>
                {spanLabel(t)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="dayspan-preview" aria-hidden="true">
        <div className="dayspan-track">
          <div className="dayspan-fill" style={{ width: pct }} />
          <div className="dayspan-dot" style={{ left: pct }} />
        </div>
        <div className="dayspan-ends small muted">
          <span>{spanLabel(s)}</span>
          <span>{spanLabel(e)}</span>
        </div>
      </div>
      <p className="small muted">
        {at <= 0
          ? `Your day hasn't started yet. A ${hours % 1 ? hours.toFixed(1) : hours}-hour day ahead.`
          : at >= 1
            ? 'Your day is done. The line stays full until tomorrow.'
            : `Right now you’re ${Math.round(at * 100)}% through ${/^(8|11|18)(\.|$)/.test(String(hours % 1 ? hours.toFixed(1) : hours)) ? 'an' : 'a'} ${hours % 1 ? hours.toFixed(1) : hours}-hour day.`}
      </p>
    </section>
  );
}
