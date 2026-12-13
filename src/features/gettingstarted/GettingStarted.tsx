import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, today, useApi } from '../../api';
import { Icon, type IconName } from '../../components/Icon';
import { useQueryClient } from '@tanstack/react-query';
import './gettingstarted.css';

type Steps = { task: boolean; done: boolean; note: boolean; event: boolean; areas: boolean; today: boolean; look: boolean };
type Data = { show: false } | { show: true; steps: Steps; done: boolean };

const STEPS: { key: keyof Steps; icon: IconName; label: string; hint: string }[] = [
  { key: 'task', icon: 'plus', label: 'Add your first task', hint: 'Anything at all. Small is perfect.' },
  { key: 'done', icon: 'check', label: 'Check one off', hint: 'The trail behind the dot on your day line grows with every one.' },
  { key: 'note', icon: 'notes', label: 'Jot a line in today’s note', hint: 'A thought, a win, or what’s on your mind.' },
  { key: 'event', icon: 'calendar', label: 'Add an event or a calendar', hint: 'So your day shows what’s coming.' },
  { key: 'areas', icon: 'folder', label: 'Get to know your areas', hint: 'Work, Home, and the rest keep things sorted. Make them yours.' },
  { key: 'today', icon: 'arrange', label: 'Make Today your own', hint: 'Add, remove, and rearrange what’s on this page.' },
  { key: 'look', icon: 'palette', label: 'Pick a look you like', hint: 'Make it feel like yours.' },
];

/**
 * A few first steps on Today for a new account. Each checks itself off when you actually do it; tapping one
 * takes you to the spot. It ends with a small "You're all set," and you can close it any time.
 */
export function GettingStarted({ nudge }: { nudge: string }) {
  const { data, refetch } = useApi<Data>('/api/getting-started', ['getting-started']);
  const qc = useQueryClient();
  const nav = useNavigate();
  // Whatever changed on Today (a task added, one checked off) may have finished a step.
  useEffect(() => {
    void refetch();
  }, [nudge, refetch]);
  if (!data?.show) return null;
  const doneCount = STEPS.filter((s) => data.steps[s.key]).length;

  const close = async () => {
    qc.setQueryData(['getting-started'], { show: false });
    await api('/api/getting-started/close', { method: 'POST' }).catch(() => {});
  };

  const go = (key: keyof Steps) => {
    if (key === 'task' || key === 'done') {
      const input = document.querySelector<HTMLInputElement>('.today-tiles .add-row input, .today-tiles .add-row textarea');
      if (input) {
        // Focus inside the tap, so a phone opens its keyboard (and the tab bar steps aside, as it does for typing).
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      nav('/tasks');
    } else if (key === 'note') nav(`/daily/${today()}`);
    else if (key === 'event') nav('/calendar');
    else if (key === 'areas') nav('/settings/areas');
    else if (key === 'today') {
      const row = document.querySelector<HTMLElement>('.tile-add-row');
      row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      row?.classList.add('gs-glow');
      window.setTimeout(() => row?.classList.remove('gs-glow'), 2400);
    }
    else nav('/settings/appearance/theme');
  };

  if (data.done)
    return (
      <section className="gs gs-done" aria-live="polite">
        <span className="gs-burst" aria-hidden="true">
          <Icon name="sparkle" size={22} />
        </span>
        <div className="gs-done-text">
          <h2>You’re all set</h2>
          <p>That’s everything. From here, just do your best.</p>
        </div>
        <button type="button" className="btn sm" onClick={close}>
          Thanks
        </button>
      </section>
    );

  return (
    <section className="gs" aria-label="Getting started">
      <header className="gs-head">
        <h2>Getting started</h2>
        <span className="gs-count">
          {doneCount} of {STEPS.length}
        </span>
      </header>
      <div className="gs-bar" aria-hidden="true">
        <span style={{ width: `${(doneCount / STEPS.length) * 100}%` }} />
      </div>
      <ul className="gs-list">
        {STEPS.map((s) => {
          const ok = data.steps[s.key];
          return (
            <li key={s.key}>
              <button type="button" className={`gs-step${ok ? ' ok' : ''}`} onClick={() => go(s.key)} disabled={ok}>
                <span className="gs-mark" aria-hidden="true">
                  {ok ? <Icon name="check" size={14} /> : <Icon name={s.icon} size={15} />}
                </span>
                <span className="gs-words">
                  <b>{s.label}</b>
                  {!ok && <small>{s.hint}</small>}
                </span>
                {!ok && <Icon name="chevron" size={14} className="gs-go" />}
                <span className="sr-only">{ok ? ', done' : ''}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="gs-skip" onClick={close}>
        I’ll explore on my own
      </button>
    </section>
  );
}
