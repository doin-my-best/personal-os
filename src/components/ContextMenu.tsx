import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';

/* One right-click menu for the whole app (desktop). Anything can open it with its own entries: tasks,
   events, and whatever comes next. Phones keep their long press for dragging, so it's mouse and keyboard
   only: right-click, the keyboard's menu key, or Shift+F10. */

export type MenuEntry =
  | 'sep'
  | {
      label: string;
      icon?: IconName;
      /** A color dot instead of an icon (areas). */
      dot?: string;
      hint?: string;
      /** Its keyboard shortcut, shown on the right. */
      keys?: string;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      run?: () => void;
      /** A second menu beside this one. */
      sub?: MenuEntry[];
      /** Or something custom beside it, like a calendar. Call close when it's done. */
      panel?: (close: () => void) => ReactNode;
    };

type Open = { x: number; y: number; entries: MenuEntry[]; label: string } | null;
let state: Open = null;
const subs = new Set<() => void>();
const set = (s: Open) => {
  state = s;
  subs.forEach((f) => f());
};
/** What opened the menu, so focus goes back there when it closes. */
let opener: HTMLElement | null = null;
export const closeMenu = () => set(null);

/** Right-click and keyboard menus only on screens with a real pointer. */
export const hasMouse = () => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/** Opens the menu at the pointer (or under the element, from the keyboard). */
export function openMenu(e: { clientX?: number; clientY?: number; currentTarget: Element }, entries: MenuEntry[], label: string) {
  const active = document.activeElement as HTMLElement | null;
  opener =
    active && active !== document.body && e.currentTarget.contains(active)
      ? active
      : (e.currentTarget.querySelector<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"])') ?? (e.currentTarget as HTMLElement));
  let x = e.clientX ?? 0;
  let y = e.clientY ?? 0;
  if (!x && !y) {
    const r = e.currentTarget.getBoundingClientRect();
    x = r.left + 16;
    y = r.bottom;
  }
  set({ x, y, entries, label });
}

/** Props that give an element a right-click menu (and the menu key / Shift+F10 when it has focus). */
export function menuProps(entries: () => MenuEntry[], label: string) {
  return {
    onContextMenu: (e: React.MouseEvent) => {
      if (!hasMouse() || e.shiftKey) return; // Shift+right-click keeps the browser's own menu.
      e.preventDefault();
      e.stopPropagation();
      openMenu(e, entries(), label);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        openMenu({ currentTarget: e.currentTarget }, entries(), label);
      }
    },
  };
}

const usable = (x: MenuEntry): x is Exclude<MenuEntry, 'sep'> => x !== 'sep' && !x.disabled;

function List({
  entries,
  x,
  y,
  flipX,
  label,
  depth,
  onDone,
  onBack,
  grab = true,
}: {
  /** Take the keyboard focus when it opens (not when a submenu opens on hover). */
  grab?: boolean;
  entries: MenuEntry[];
  x: number;
  y: number;
  /** Where its right edge goes if it has to open to the left instead. */
  flipX?: number;
  label: string;
  depth: number;
  onDone: () => void;
  onBack?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [active, setActive] = useState(-1);
  const [opened, setOpened] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [byKey, setByKey] = useState(false);

  // Keep it on screen: flip left or up when it would run off the edge.
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    const left = x + r.width > window.innerWidth - 8 ? Math.max(8, (flipX ?? x) - r.width) : x;
    const top = y + r.height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - 8 - r.height) : y;
    setPos({ left, top });
  }, [x, y, flipX]);
  useEffect(() => {
    if (grab) box.current?.focus();
  }, [grab]);

  const buttons = () => (box.current ? Array.from(box.current.querySelectorAll<HTMLButtonElement>(':scope > .cm-item')) : []);
  const button = (i: number | null) => buttons().find((b) => Number(b.dataset.i) === i);
  const openSub = (i: number, el: HTMLElement, key = false) => {
    const e = entries[i];
    if (e === 'sep' || (!e.sub && !e.panel)) return setOpened(null);
    setByKey(key);
    setAnchor(el.getBoundingClientRect());
    setOpened(i);
  };
  const choose = (i: number, el: HTMLElement) => {
    const e = entries[i];
    if (!usable(e)) return;
    if (e.sub || e.panel) return openSub(i, el, true);
    onDone();
    e.run?.();
  };
  const indexes = entries.map((e, i) => (usable(e) ? i : -1)).filter((i) => i >= 0);
  const move = (d: number) => {
    const at = indexes.indexOf(active);
    const next = indexes[(at + d + indexes.length) % indexes.length];
    setActive(next);
    button(next)?.focus();
  };

  const sub = opened !== null && entries[opened] !== 'sep' ? entries[opened] : null;
  /** Closing a submenu puts you back on the row that opened it. */
  const back = () => {
    const at = opened;
    setOpened(null);
    button(at)?.focus();
  };
  return (
    <>
      <div
        ref={box}
        className="cm"
        role="menu"
        aria-label={label}
        tabIndex={-1}
        style={{ left: pos.left, top: pos.top }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('cm-item')) return;
          if (e.key === 'ArrowDown') (e.preventDefault(), move(1));
          else if (e.key === 'ArrowUp') (e.preventDefault(), move(-1));
          else if (e.key === 'ArrowRight' && active >= 0) {
            const el = button(active);
            if (el) openSub(active, el, true);
          } else if (e.key === 'ArrowLeft' && onBack) (e.preventDefault(), onBack());
          else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), onBack ? onBack() : onDone());
        }}
      >
        {entries.map((e, i) =>
          e === 'sep' ? (
            <div key={`s${i}`} className="cm-sep" role="separator" />
          ) : (
            <button
              key={e.label}
              type="button"
              role={e.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={e.checked}
              aria-haspopup={e.sub || e.panel ? 'menu' : undefined}
              aria-expanded={e.sub || e.panel ? opened === i : undefined}
              data-i={i}
              disabled={e.disabled}
              className={`cm-item${e.danger ? ' danger' : ''}${opened === i ? ' open' : ''}`}
              onMouseEnter={(ev) => {
                setActive(i);
                if (e.sub || e.panel) openSub(i, ev.currentTarget);
                else setOpened(null);
              }}
              onFocus={() => setActive(i)}
              onClick={(ev) => choose(i, ev.currentTarget)}
            >
              <span className="cm-ic">
                {e.dot ? <i style={{ background: e.dot }} /> : e.icon ? <Icon name={e.icon} size={15} /> : null}
              </span>
              <span className="cm-label">{e.label}</span>
              {e.hint && <span className="cm-hint">{e.hint}</span>}
              {e.keys && <kbd className="cm-keys">{e.keys}</kbd>}
              {e.checked && <Icon name="check" size={14} className="cm-check" />}
              {(e.sub || e.panel) && <Icon name="chevronRight" size={14} className="cm-more" />}
            </button>
          ),
        )}
      </div>
      {sub && anchor && sub.sub && (
        <List key={opened} entries={sub.sub} x={anchor.right + 2} y={anchor.top - 5} flipX={anchor.left - 2} label={sub.label} depth={depth + 1} onDone={onDone} onBack={back} grab={byKey} />
      )}
      {sub && anchor && !sub.sub && sub.panel && (
        <Panel key={opened} anchor={anchor} onBack={back} grab={byKey}>
          {sub.panel(onDone)}
        </Panel>
      )}
    </>
  );
}

/** A custom submenu (the calendar), placed beside its row and kept on screen. */
function Panel({ anchor, onBack, grab, children }: { anchor: DOMRect; onBack: () => void; grab: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.right + 2, top: anchor.top - 5 });
  useEffect(() => {
    if (grab) box.current?.querySelector<HTMLElement>('button, input')?.focus();
  }, [grab]);
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    const left = anchor.right + 2 + r.width > window.innerWidth - 8 ? Math.max(8, anchor.left - r.width - 2) : anchor.right + 2;
    const top = anchor.top - 5 + r.height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - 8 - r.height) : anchor.top - 5;
    setPos({ left, top });
  }, [anchor]);
  return (
    <div
      ref={box}
      className="cm cm-panel"
      style={pos}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'ArrowLeft') {
          if (e.key === 'ArrowLeft' && (e.target as HTMLElement).tagName === 'INPUT') return;
          e.preventDefault();
          e.stopPropagation();
          onBack();
        }
      }}
    >
      {children}
    </div>
  );
}

/** Where the browser's own menu still earns its place: typing (spellcheck, paste), links (new tab), pictures, and selected text. */
const keepsBrowserMenu = (el: Element | null) =>
  !!el?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], a[href], img, video, .cm, [data-browser-menu]') ||
  !!window.getSelection()?.toString().trim();

/** Mounted once, in the app shell. */
export function ContextMenuHost() {
  // Plain app surfaces get no menu at all rather than the browser's (Shift+right-click still opens it).
  useEffect(() => {
    const quiet = (e: MouseEvent) => {
      if (e.defaultPrevented || e.shiftKey || !hasMouse()) return;
      if (!keepsBrowserMenu(e.target as Element)) e.preventDefault();
    };
    window.addEventListener('contextmenu', quiet);
    return () => window.removeEventListener('contextmenu', quiet);
  }, []);
  const open = useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => state,
  );
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.('.cm')) closeMenu();
    };
    const back = (e: KeyboardEvent) => e.key === 'Escape' && closeMenu();
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', closeMenu, { passive: true });
    window.addEventListener('resize', closeMenu);
    window.addEventListener('keydown', back);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', closeMenu);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('keydown', back);
      // Back to where you were, for keyboard users (unless the choice moved focus somewhere on purpose).
      const at = document.activeElement;
      if (opener?.isConnected && (!at || at === document.body || !at.isConnected || at.closest('.cm'))) opener.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return createPortal(<List key={`${open.x},${open.y}`} entries={open.entries} x={open.x} y={open.y} label={open.label} depth={0} onDone={closeMenu} />, document.body);
}
