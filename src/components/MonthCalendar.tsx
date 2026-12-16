import { getPrefs } from '../lib/prefs';
import { localDate, today } from '../api';
import { Icon } from './Icon';

export type DayMarks = Record<
  string,
  {
    meetings: number;
    daily: boolean;
    /** One color per event, for a dot each (up to three, then a "+"). Replaces the single meetings dot. */
    dots?: string[];
    /** Someone's birthday: a tiny cake. */
    birthday?: boolean;
  }
>;

/** Most event dots a day shows before a "+". */
const MAX_DOTS = 3;

export const monthOf = (d: string) => d.slice(0, 7);

export function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split('-').map(Number);
  return localDate(new Date(y, m - 1 + n, 1)).slice(0, 7);
}

/**
 * Month grid with a dot for days that have meetings and a dot for days with a daily note, or, when a day's
 * marks carry `dots`, one dot per event in its own color plus a cake for birthdays.
 */
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function MonthCalendar({
  ym,
  setYm,
  selected,
  onSelect,
  marks,
  dotLabel = 'Meeting',
  legend = true,
  sticky = false,
}: {
  ym: string;
  setYm: (ym: string) => void;
  selected: string | null;
  onSelect: (d: string | null) => void;
  marks: DayMarks;
  /** What the first dot stands for. */
  dotLabel?: string;
  legend?: boolean;
  /** A tap on the selected day picks it again instead of clearing it (null then only means the Today button). */
  sticky?: boolean;
}) {
  const [y, m] = ym.split('-').map(Number);
  const ws = getPrefs().weekStart;
  const lead = (new Date(y, m - 1, 1).getDay() - ws + 7) % 7;
  const days = new Date(y, m, 0).getDate();
  const t = today();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  const label = new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="cal">
      <div className="cal-head">
        <button className="icon-btn" aria-label="Previous month" onClick={() => setYm(shiftMonth(ym, -1))}>
          <Icon name="chevronLeft" size={18} />
        </button>
        <span className="cal-title">{label}</span>
        <button className="icon-btn" aria-label="Next month" onClick={() => setYm(shiftMonth(ym, 1))}>
          <Icon name="chevronRight" size={18} />
        </button>
        {(ym !== monthOf(t) || selected) && (
          <button
            className="btn ghost sm"
            onClick={() => {
              setYm(monthOf(t));
              onSelect(null);
            }}
          >
            Today
          </button>
        )}
      </div>
      <div className="cal-grid" role="group" aria-label={label}>
        {[...DOW.slice(ws), ...DOW.slice(0, ws)].map((d, i) => (
          <span key={i} className="cal-dow" aria-hidden="true">
            {d}
          </span>
        ))}
        {cells.map((d, i) =>
          d ? (
            <button
              key={d}
              className={`cal-day${d === t ? ' today' : ''}${d === selected ? ' sel' : ''}`}
              onClick={() => onSelect(d === selected && !sticky ? null : d)}
              aria-pressed={d === selected}
              aria-label={`${new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${marks[d]?.meetings ? `, ${marks[d].meetings} ${dotLabel.toLowerCase()}${marks[d].meetings > 1 ? 's' : ''}` : ''}${marks[d]?.birthday ? ', a birthday' : ''}${marks[d]?.daily ? ', daily note' : ''}`}
            >
              <span className="num">{Number(d.slice(8))}</span>
              <span className="cal-dots" aria-hidden="true">
                {marks[d]?.dots ? (
                  <>
                    {marks[d].birthday && <Icon name="cake" size={9} className="cal-cake" />}
                    {marks[d].dots!.slice(0, MAX_DOTS).map((c, k) => (
                      <i key={k} className="dot-ev" style={{ background: c }} />
                    ))}
                    {marks[d].dots!.length > MAX_DOTS && <span className="dot-more">+</span>}
                  </>
                ) : (
                  <>
                    {!!marks[d]?.meetings && <i className="dot-meeting" />}
                    {marks[d]?.daily && <i className="dot-daily" />}
                  </>
                )}
              </span>
            </button>
          ) : (
            <span key={`b${i}`} />
          ),
        )}
      </div>
      {legend && (
        <div className="cal-legend">
          <span>
            <i className="dot-meeting" /> {dotLabel}
          </span>
          <span>
            <i className="dot-daily" /> Daily note
          </span>
        </div>
      )}
    </div>
  );
}
