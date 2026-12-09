import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DayLine } from './DayLine';
import { useUI } from '../ui';
import { BrandGlyph } from './Brand';
import { Icon } from './Icon';

type Props = {
  /** A plain string becomes the page title; pass an element for an icon title or an editable title. */
  title: ReactNode;
  /** A back link on the top line. */
  back?: { to: string; label: string };
  /** Small caps text on the top line. Left out (with no back link), the top line shows the app's name. */
  eyebrow?: ReactNode;
  /** A small link or note at the right end of the top line. */
  aside?: ReactNode;
  /** Buttons at the right end of the title line. */
  actions?: ReactNode;
  /** Makes the time at the end of the day line a quiet button (Today uses it to open other days). */
  onDayTime?: () => void;
  /** A Settings gear beside search on a phone (Today has it, since the tab bar no longer does). Pass a note to show a dot. */
  gear?: boolean | string;
};

/**
 * Every screen's header. The top line, title line, and day line have fixed heights,
 * so titles and day lines sit at the same height on every screen.
 */
export function PageHeader({ title, back, eyebrow, aside, actions, onDayTime, gear }: Props) {
  const ui = useUI();
  return (
    <header className="ph">
      <div className="ph-top">
        {back && (
          <Link to={back.to} className="eyebrow back">
            <Icon name="back" size={14} /> {back.label}
          </Link>
        )}
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        {/* Top-level pages (no back link, no eyebrow of their own) carry the app's name here. */}
        {!back && !eyebrow && (
          <span className="eyebrow brand-eyebrow">
            <BrandGlyph size={8} />
            Doin’ My Best
          </span>
        )}
        {aside && <span className="ph-aside">{aside}</span>}
        {/* On a phone there's no ⌘K, so search lives at the top of every screen. */}
        <button type="button" className="ph-search" aria-label="Search" onClick={() => ui.openPalette()}>
          <Icon name="search" size={17} />
        </button>
        {gear && (
          <Link to="/settings" className="ph-search ph-gear" aria-label={typeof gear === 'string' ? `Settings, ${gear}` : 'Settings'}>
            <Icon name="settings" size={17} />
            {typeof gear === 'string' && <span className="dot" aria-hidden="true" />}
          </Link>
        )}
      </div>
      <div className="ph-main">
        <div className="ph-title">{typeof title === 'string' ? <h1 className="title">{title}</h1> : title}</div>
        {actions && <div className="ph-actions">{actions}</div>}
      </div>
      <DayLine onTime={onDayTime} />
    </header>
  );
}
