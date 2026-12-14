import { useApi } from '../api';

/**
 * Doin' More: is this person a supporter right now (on the trial, a plan, or lifetime)? Looks, sounds, and finishes
 * marked for supporters check this. React screens use the hook; the few places outside React (sounds, haptics)
 * read the last known answer, which the app keeps current.
 */
type Plan = { tier: string; active: boolean };

let last = (() => {
  try {
    return localStorage.getItem('dmb-supporter') === '1';
  } catch {
    return false;
  }
})();

export const isSupporter = () => last;

export function useSupporter(): boolean {
  const { data } = useApi<Plan>('/api/plan', ['plan']);
  const on = data ? data.active : last;
  if (data && on !== last) {
    last = on;
    try {
      localStorage.setItem('dmb-supporter', on ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  }
  return on;
}
