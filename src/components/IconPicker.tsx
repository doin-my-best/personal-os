import { useRef, useState } from 'react';
import { useDismiss } from '../ui';
import { ICON_CHOICES, Icon, type IconName } from './Icon';

export function IconPicker({ value, onPick, label }: { value: IconName; onPick: (n: IconName) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div className="icon-picker" ref={ref}>
      <button className="icon-choice current" onClick={() => setOpen((o) => !o)} aria-label={`Change icon for ${label}`} aria-expanded={open}>
        <Icon name={value} size={20} />
      </button>
      {open && (
        <div className="icon-grid" role="listbox" aria-label={`Icons for ${label}`}>
          {ICON_CHOICES.map((n) => (
            <button
              key={n}
              role="option"
              aria-selected={n === value}
              aria-label={n}
              className={`icon-choice${n === value ? ' on' : ''}`}
              onClick={() => {
                onPick(n);
                setOpen(false);
              }}
            >
              <Icon name={n} size={18} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
