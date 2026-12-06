import { type Habit, today, useApi } from '../../api';
import { PageHeader } from '../../components/PageHeader';
import { HabitManager, HISTORY } from './HabitSettings';
import { HabitRow, useHabitLog } from './HabitsPanel';
import './habits.css';

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const word = (n: number) => WORDS[n] ?? String(n);

/** A warm line about today, never a scolding one. */
function cheer(todays: Habit[]) {
  const n = todays.length;
  const done = todays.filter((h) => h.today >= h.target).length;
  if (!n) return 'Nothing scheduled today. Rest counts too.';
  if (done === n) return n === 1 ? 'Done for today. Lovely.' : `${word(n)} for ${word(n).toLowerCase()} today. Lovely.`;
  if (n - done === 1) return "One more and today's a clean sweep.";
  if (!done) return 'A fresh day. Start with whichever feels easiest.';
  return `${word(done)} of ${n} done. Nice going.`;
}

/** Habits: today's check-ins, each habit's history and streaks, and editing, all in one place. */
export function HabitsPage() {
  const d = today();
  const { data } = useApi<Habit[]>(`/api/habits?date=${d}&history=${HISTORY}`, ['habits-settings']);
  const log = useHabitLog(d);
  const todays = (data ?? []).filter((h) => !h.archived && h.scheduledToday);
  return (
    <div className="page habits-page">
      <PageHeader title="Habits" back={{ to: '/', label: 'Today' }} />
      {data && <p className="hp-cheer">{cheer(todays)}</p>}
      {todays.length > 0 && (
        <section className="section panel">
          <h2 className="h2 panel-head">Today</h2>
          <ul className="hb-list roomy">
            {todays.map((h) => (
              <HabitRow key={h.id} h={h} roomy onLog={(v) => log(h, v)} />
            ))}
          </ul>
        </section>
      )}
      <HabitManager />
    </div>
  );
}
