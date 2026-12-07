import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAct, useApi } from '../../api';
import { Icon } from '../../components/Icon';
import './people.css';

/** Someone it's been a while since you caught up with. */
export type DuePerson = {
  id: string;
  name: string;
  firstName: string;
  area: string | null;
  keepInTouchWeeks: number;
  lastContact: string;
  daysSince: number;
};

export const DUE_KEY = ['/api/people/keep-in-touch'];

export function useDue() {
  return useApi<DuePerson[]>('/api/people/keep-in-touch', DUE_KEY);
}

/** "a few weeks", "about two months": soft, never a count of days to feel bad about. */
export function softWhile(days: number) {
  if (days < 10) return 'a week or so';
  if (days < 21) return 'a couple of weeks';
  if (days < 45) return 'a few weeks';
  if (days < 75) return 'about two months';
  if (days < 120) return 'a few months';
  return 'a while';
}

/** Mark a catch up: they leave the list right away; the server records today. */
export function useCaughtUp() {
  const act = useAct();
  const qc = useQueryClient();
  return (id: string) => {
    qc.setQueryData<DuePerson[]>(DUE_KEY, (d) => d?.filter((p) => p.id !== id));
    return act({
      path: `/api/people/${id}/caught-up`,
      method: 'POST',
      body: {},
    }).catch(() => qc.invalidateQueries({ queryKey: DUE_KEY }));
  };
}

/** The quiet nudge: a few names, each with "We caught up". Nothing at all when no one is due. */
export function KeepInTouch({ limit = 3, compact = false }: { limit?: number; compact?: boolean }) {
  const { data } = useDue();
  const caughtUp = useCaughtUp();
  if (!data?.length) return null;
  const shown = data.slice(0, limit);
  return (
    <div className={`kit${compact ? ' compact' : ''}`}>
      {!compact && (
        <p className="kit-intro small muted">
          <Icon name="heart" size={14} /> A few people you might like to catch up with
        </p>
      )}
      <ul className="rows kit-rows">
        {shown.map((p) => (
          <li key={p.id} className="kit-row">
            <Link to={`/people/${p.id}`} className="kit-who">
              <span className="row-title">{p.name}</span>
              <span className="small muted">It’s been {softWhile(p.daysSince)} since you caught up</span>
            </Link>
            <button type="button" className="btn ghost sm" onClick={() => void caughtUp(p.id)}>
              We caught up
            </button>
          </li>
        ))}
      </ul>
      {data.length > shown.length && (
        <p className="small muted kit-more">
          And {data.length - shown.length} more on <Link to="/people">People</Link>
        </p>
      )}
    </div>
  );
}
