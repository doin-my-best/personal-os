import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DayLine } from './DayLine';
import { useUI } from '../ui';
import { Brand } from './Brand';
import { Icon } from './Icon';

type Props = {
  /** A plain string becomes the page title; pass an element for an icon title or an editable title. */
  title: ReactNode;
  /** A back link on the top line. */
  back?: { to: string; label: string };
  /** Small caps text on the top line, such as the weekday. */
  eyebrow?: ReactNode;
  /** A small link or note at the right end of the top line. */
  aside?: ReactNode;
  /** Buttons at the right end of the title line. */
  actions?: ReactNode;
};

/**
 * Every screen's header. The top line, title line, and day line have fixed heights,
 * so titles and day lines sit at the same height on every screen.
 */
export function PageHeader({ title, back, eyebrow, aside, actions }: Props) {
  const ui = useUI();
  return (
    <header className="ph">
      {/* Phones: the app's name, quietly centered at the top of every screen (the sidebar carries it on desktop). */}
      <div className="ph-brand">
        <Brand size="xs" />
      </div>
      <div className="ph-top">
        {back && (
          <Link to={back.to} className="eyebrow back">
            <Icon name="back" size={14} /> {back.label}
          </Link>
        )}
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        {aside && <span className="ph-aside">{aside}</span>}
        {/* On a phone there's no ⌘K, so search lives at the top of every screen. */}
        <button type="button" className="ph-search" aria-label="Search" onClick={() => ui.openPalette()}>
          <Icon name="search" size={17} />
        </button>
      </div>
      <div className="ph-main">
        <div className="ph-title">{typeof title === 'string' ? <h1 className="title">{title}</h1> : title}</div>
        {actions && <div className="ph-actions">{actions}</div>}
      </div>
      <DayLine />
    </header>
  );
}
