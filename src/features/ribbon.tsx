import { useAreas } from '../areas';

/** The ribbon covers the same waking day as the day line: 6 AM to midnight. */
const START = 6 * 60;
const END = 24 * 60;
/** Each finish paints a band this share of the day wide, so a single one still shows. */
const WIDTH = 0.022;

export type Mark = { m: number; area: string | null };

export const marksFrom = (done: { completedAt: string; area: string | null }[]): Mark[] =>
  done.map((x) => {
    const d = new Date(x.completedAt);
    return { m: d.getHours() * 60 + d.getMinutes(), area: x.area };
  });

/** A wide band of the day, colored by area wherever something got done. */
export function DayRibbon({ marks, size = 'lg' }: { marks: Mark[]; size?: 'lg' | 'sm' }) {
  const areas = useAreas();
  const at = (m: number) => Math.min(1, Math.max(0, (m - START) / (END - START)));
  return (
    <div className={`ribbon ${size}`} role="img" aria-label={marks.length ? `${marks.length} done across the day` : 'Nothing marked done'}>
      <div className="ribbon-band">
        {marks.map((k, i) => {
          const x = Math.min(1 - WIDTH, Math.max(0, at(k.m) - WIDTH / 2));
          return (
            <span
              key={i}
              style={{ left: `${(x * 100).toFixed(2)}%`, width: `${WIDTH * 100}%`, background: k.area ? areas.color(k.area) : 'var(--text-3)' }}
            />
          );
        })}
      </div>
      {size === 'lg' && (
        <div className="ribbon-hours" aria-hidden="true">
          <span>6a</span>
          <span>noon</span>
          <span>6p</span>
          <span>12a</span>
        </div>
      )}
    </div>
  );
}
