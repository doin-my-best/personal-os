import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { newId, useAct, useApi, useRemove } from '../api';
import { Icon } from '../components/Icon';
import { IconPicker } from '../components/IconPicker';
import { SortableList } from '../components/SortableList';
import { useIcons, useSettings } from '../settings';
import { useUI } from '../ui';
import type { ListT } from './Hobbies';
import './settings-hobbies.css';

const KEY = ['/api/lists?section=hobbies'];

/**
 * Settings → Hobbies: managing your hobby lists. Make one, rename it, pick its icon, drag it into order, or delete
 * it (with a moment to undo). Using the lists happens on the Hobbies page.
 */
export function HobbyListsSection() {
  const { data } = useApi<ListT[]>('/api/lists?section=hobbies');
  const { data: settings } = useSettings();
  const icons = useIcons();
  const act = useAct();
  const remove = useRemove();
  const ui = useUI();
  const qc = useQueryClient();
  const [name, setName] = useState('');

  const add = () => {
    const n = name.trim();
    if (!n) return;
    setName('');
    void act({ path: '/api/lists', body: { id: newId(), name: n, section: 'hobbies' } }).catch(() => ui.toast("That didn't save. Try again in a moment."));
  };
  const reorder = (next: ListT[]) => {
    // Shows in the new order at once; the save follows.
    qc.setQueryData(KEY, next);
    void act({ path: '/api/lists/reorder', body: { ids: next.map((l) => l.id) } }).catch(() => ui.toast("Couldn't save that order. Try again."));
  };
  const rename = (l: ListT, value: string) => {
    const n = value.trim();
    if (!n || n === l.name) return;
    void act({ path: `/api/lists/${l.id}`, method: 'PATCH', body: { name: n } }).catch(() => ui.toast("Couldn't rename that. Try again."));
  };
  const setIcon = (l: ListT, icon: string) =>
    void act({ path: '/api/settings', method: 'PATCH', body: { listIcons: { ...(settings?.listIcons ?? {}), [l.id]: icon } } }).catch((e) => ui.toast((e as Error).message));

  return (
    <section className="section">
      <h2 className="h2">Your lists</h2>
      <p className="muted small">Drag to reorder, tap the icon to change it, or rename right here. Adding and checking things off happens on the Hobbies page.</p>
      {data && !data.length && <p className="empty">No lists yet. Start one below.</p>}
      <SortableList
        items={data ?? []}
        keyOf={(l) => l.id}
        labelOf={(l) => l.name}
        onReorder={reorder}
        className="rows hobby-settings"
        itemClassName="row hobby-setting"
        render={(l, grip) => (
          <>
            {grip}
            <IconPicker value={icons.list(l)} label={l.name} onPick={(n) => setIcon(l, n)} />
            <input
              className="input bare hobby-name"
              defaultValue={l.name}
              key={l.name}
              aria-label={`Rename ${l.name}`}
              onBlur={(e) => rename(l, e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.currentTarget.value = l.name;
                  e.currentTarget.blur();
                }
              }}
            />
            <span className="small faint nowrap">{l.items.filter((i) => !i.done).length || ''}</span>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Delete ${l.name}`}
              title={`Delete ${l.name}`}
              onClick={() => remove(`/api/lists/${l.id}`, l.id, `Deleted ${l.name}`).catch(() => ui.toast("Couldn't delete that list. Try again."))}
            >
              <Icon name="trash" size={16} />
            </button>
          </>
        )}
      />
      <form
        className="add-row hobby-new"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Icon name="plus" size={18} />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New list, like Board games" aria-label="New list name" />
      </form>
    </section>
  );
}
