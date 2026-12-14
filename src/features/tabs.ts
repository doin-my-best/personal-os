import type { IconName } from '../components/Icon';
import type { FeatureId } from './registry';
import type { TabId } from './tabIds';

export type { TabId };

/**
 * The bottom tab bar (and the top of the sidebar): Today always comes first, then three places you choose.
 * A place that belongs to a feature only shows while that feature is on.
 */
export type TabDef = { id: TabId; to: string; label: string; icon: IconName; match: string[]; feature?: FeatureId };

export const TAB_CHOICES: TabDef[] = [
  { id: 'tasks', to: '/tasks', label: 'Tasks', icon: 'tasks', match: ['/tasks', '/t/', '/catch-up'] },
  { id: 'calendar', to: '/calendar', label: 'Calendar', icon: 'calendar', match: ['/calendar', '/e/'] },
  { id: 'notes', to: '/notes', label: 'Notes', icon: 'notes', match: ['/notes', '/daily'] },
  { id: 'habits', to: '/habits', label: 'Habits', icon: 'leaf', match: ['/habits'], feature: 'habits' },
  { id: 'people', to: '/people', label: 'People', icon: 'people', match: ['/people'], feature: 'people' },
  { id: 'hobbies', to: '/hobbies', label: 'Hobbies', icon: 'hobbies', match: ['/hobbies', '/lists'], feature: 'hobbies' },
  { id: 'groceries', to: '/groceries', label: 'Groceries', icon: 'cart', match: ['/groceries'], feature: 'groceries' },
];
export const DEFAULT_TABS: TabId[] = ['tasks', 'calendar', 'notes'];

/** Your three tabs after Today, skipping any whose feature is off and filling gaps from the usual three. */
export function chosenTabs(saved: TabId[] | undefined, featureOn: (f: FeatureId) => boolean): TabDef[] {
  const ok = (id: TabId) => {
    const d = TAB_CHOICES.find((t) => t.id === id);
    return !!d && (!d.feature || featureOn(d.feature));
  };
  const picked = (saved ?? DEFAULT_TABS).filter(ok).slice(0, 3);
  for (const id of DEFAULT_TABS) if (picked.length < 3 && !picked.includes(id)) picked.push(id);
  return picked.map((id) => TAB_CHOICES.find((t) => t.id === id)!);
}
