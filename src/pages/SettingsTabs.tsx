import { useState } from 'react';
import { Icon } from '../components/Icon';
import { useFeatures } from '../features/registry';
import { TAB_CHOICES, type TabId, chosenTabs } from '../features/tabs';
import type { Settings } from '../settings';
import './settings-tabs.css';

/**
 * Settings › Experience › Tab bar: Today stays first, and you choose the three places after it. Tap a spot in the
 * little tab bar, then tap what should go there. A place already in another spot swaps over.
 */
export function TabsSection({ value, save }: { value: TabId[] | null | undefined; save: (b: Partial<Settings>) => unknown }) {
  const feats = useFeatures();
  const tabs = chosenTabs(value ?? undefined, feats.on).map((t) => t.id);
  const [slot, setSlot] = useState(0);
  const offer = TAB_CHOICES.filter((t) => !t.feature || feats.on(t.feature));
  const put = (id: TabId) => {
    const next = [...tabs];
    const was = next.indexOf(id);
    if (was === slot) return;
    if (was >= 0) next[was] = next[slot];
    next[slot] = id;
    void save({ tabs: next });
    setSlot((s) => (s + 1) % 3);
  };
  const def = (id: TabId) => TAB_CHOICES.find((t) => t.id === id)!;
  return (
    <section className="section" id="tabs" style={{ gap: 14 }}>
      <h2 className="h2">Tab bar</h2>
      <p className="small muted">This is the bar along the bottom on phones. On a bigger screen, the sidebar has everything. Today always comes first. Tap a spot below, then choose what goes there.</p>
      <div className="tabs-preview" role="group" aria-label="Your tab bar">
        <span className="tabs-slot fixed">
          <Icon name="today" size={20} />
          <span>Today</span>
        </span>
        {tabs.slice(0, 1).map((id) => (
          <button key={id} type="button" className={`tabs-slot${slot === 0 ? ' on' : ''}`} onClick={() => setSlot(0)} aria-pressed={slot === 0}>
            <Icon name={def(id).icon} size={20} />
            <span>{def(id).label}</span>
          </button>
        ))}
        <span className="tabs-plus" aria-hidden="true">
          <Icon name="plus" size={18} stroke={2.2} />
        </span>
        {tabs.slice(1).map((id, i) => (
          <button key={id} type="button" className={`tabs-slot${slot === i + 1 ? ' on' : ''}`} onClick={() => setSlot(i + 1)} aria-pressed={slot === i + 1}>
            <Icon name={def(id).icon} size={20} />
            <span>{def(id).label}</span>
          </button>
        ))}
      </div>
      <ul className="rows" aria-label={`What goes in spot ${slot + 2}`}>
        {offer.map((t) => {
          const at = tabs.indexOf(t.id);
          return (
            <li key={t.id}>
              <button type="button" className={`row tabs-choice${at === slot ? ' on' : ''}`} onClick={() => put(t.id)}>
                <Icon name={t.icon} size={18} />
                <span className="row-title">{t.label}</span>
                <span className="small muted">{at === slot ? 'Here now' : at >= 0 ? 'In another spot (tap to swap)' : ''}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {(value?.length ?? 0) > 0 && (
        <button type="button" className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => void save({ tabs: null })}>
          Back to Tasks, Calendar, and Notes
        </button>
      )}
    </section>
  );
}
