import { useSyncExternalStore } from 'react';
import type { Item } from '../api';

/* Several tasks picked at once (desktop): Ctrl or ⌘ click to add one, Shift click for a run, Shift with the
   arrow keys from the keyboard. The bulk bar acts on whatever's picked; Escape lets go. */

let picked = new Map<string, Item>();
let anchor: string | null = null;
const subs = new Set<() => void>();
const emit = () => {
  picked = new Map(picked);
  subs.forEach((f) => f());
};

export const selection = {
  has: (id: string) => picked.has(id),
  items: () => [...picked.values()],
  size: () => picked.size,
  toggle(item: Item) {
    if (picked.has(item.id)) picked.delete(item.id);
    else picked.set(item.id, item);
    anchor = item.id;
    emit();
  },
  add(item: Item) {
    picked.set(item.id, item);
    emit();
  },
  /** From the last one picked to this one, in the order the rows are on the page. */
  range(item: Item, rows: { id: string; item: Item }[]) {
    const a = rows.findIndex((r) => r.id === anchor);
    const b = rows.findIndex((r) => r.id === item.id);
    if (a < 0 || b < 0) return selection.toggle(item);
    const [lo, hi] = a < b ? [a, b] : [b, a];
    for (const r of rows.slice(lo, hi + 1)) picked.set(r.id, r.item);
    emit();
  },
  clear() {
    if (!picked.size) return;
    picked = new Map();
    anchor = null;
    emit();
  },
};

const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f));
/** The picked tasks, live. */
export const useSelection = () => useSyncExternalStore(sub, () => picked);

/** Rows register themselves so a Shift click knows what lies between two picks. */
const rowItems = new Map<string, Item>();
export const rememberRow = (item: Item) => void rowItems.set(item.id, item);
export const rowsOnPage = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.main .row.task[data-id]'))
    .map((el) => el.dataset.id!)
    .filter((id) => rowItems.has(id))
    .map((id) => ({ id, item: rowItems.get(id)! }));
