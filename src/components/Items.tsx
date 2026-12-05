import { useState } from 'react';
import { AREA_LABEL, type Item, friendlyDate, patchItem, today, useAct } from '../api';
import { useUI } from '../ui';
import { Icon } from './Icon';

/** Shows E and M reference numbers in a title as tags. */
export function TitleText({ text }: { text: string }) {
  const parts = text.split(/\b([EM]\d{5,6})\b/);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="chip" style={{ margin: '0 2px' }}>
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function Check({ on, waiting, square, onClick, label }: { on?: boolean; waiting?: boolean; square?: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      className={`check${on ? ' on' : ''}${waiting ? ' waiting' : ''}${square ? ' square' : ''}`}
      aria-label={label}
      aria-pressed={!!on}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <Icon name="check" size={13} stroke={3} />
    </button>
  );
}

type RowProps = { item: Item; showDate?: boolean; showParent?: boolean; showArea?: boolean };

export function ItemRow({ item, showDate = true, showParent = true, showArea = true }: RowProps) {
  const act = useAct();
  const ui = useUI();
  const [completing, setCompleting] = useState(false);
  const done = item.status === 'done';
  const late = item.dueDate && item.dueDate < today() && !done;

  const toggle = async () => {
    if (done) {
      await act(patchItem(item, { status: 'open' }));
      return;
    }
    setCompleting(true);
    await new Promise((r) => setTimeout(r, 320));
    try {
      const r = await act(patchItem(item, { status: 'done' }));
      // Undo puts it back as it was: the same status, or (for a repeating task) the same date.
      const undo = { label: 'Undo', run: () => void act(patchItem(item, r.rolledTo ? { dueDate: item.dueDate } : { status: item.status })) };
      ui.toast(r.rolledTo ? `Done. Next one ${friendlyDate(r.rolledTo).toLowerCase()}.` : 'Done', undo);
      if (r.rolledTo) setCompleting(false);
    } catch (e) {
      setCompleting(false);
      ui.toast((e as Error).message);
    }
  };

  return (
    <div className={`row task${completing ? ' done-anim' : ''}${done ? ' is-done' : ''}`}>
      <Check on={done || completing} waiting={item.status === 'waiting'} onClick={toggle} label={done ? `Reopen ${item.title}` : `Complete ${item.title}`} />
      <button type="button" className="row-main" onClick={() => ui.openItem(item)}>
        <span className="row-title">
          {item.number && <span className="chip num">{item.number}</span>}
          <TitleText text={item.title} />
          {item.flagged && (
            <span className="chip flag" aria-label="Priority">
              <Icon name="flag" size={13} stroke={2} />
            </span>
          )}
        </span>
        <span className="subline">
          {showParent && item.parentId && (
            <span className="chip">
              <Icon name="corner" size={11} stroke={2} />
              {item.parentNumber ?? item.parentTitle}
            </span>
          )}
          {showArea && !item.parentId && item.area && item.area !== 'work' && <span>{AREA_LABEL[item.area]}</span>}
          {item.subTotal > 0 && (
            <span className="subcount" aria-label={`${item.subTotal - item.subOpen} of ${item.subTotal} sub-tasks done`}>
              <Icon name="list" size={12} /> {item.subTotal - item.subOpen}/{item.subTotal}
            </span>
          )}
          {item.recurrence && <Icon name="repeat" size={13} />}
          {showDate && item.dueDate && <span className={`when${late ? ' late' : ''}`}>{friendlyDate(item.dueDate)}</span>}
          {item.status === 'someday' && <span>Someday</span>}
        </span>
      </button>
    </div>
  );
}

export function ItemList({ items, empty, ...rest }: { items: Item[]; empty?: string } & Omit<RowProps, 'item'>) {
  if (!items.length) return empty ? <p className="empty">{empty}</p> : null;
  return (
    <ul className="rows">
      {items.map((i) => (
        <li key={i.id}>
          <ItemRow item={i} {...rest} />
        </li>
      ))}
    </ul>
  );
}

/** Inline "add a task" line. */
export function AddTask({ defaults, placeholder = 'Add a task' }: { defaults: Record<string, unknown>; placeholder?: string }) {
  const act = useAct();
  const ui = useUI();
  const [v, setV] = useState('');
  return (
    <form
      className="add-row"
      onSubmit={async (e) => {
        e.preventDefault();
        const title = v.trim();
        if (!title) return;
        setV('');
        try {
          await act({ path: '/api/tasks', body: { title, ...defaults } });
        } catch (err) {
          ui.toast((err as Error).message);
        }
      }}
    >
      <Icon name="plus" size={18} />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </form>
  );
}
