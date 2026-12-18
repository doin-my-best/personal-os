import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DayLine } from './DayLine';
import { useUI } from '../ui';
import { BrandGlyph } from './Brand';
import { Icon } from './Icon';
import { useUnread } from '../features/messages';
import { useSettings } from '../settings';

type Props = {
  /** This page's own settings, opened by a small sliders button beside the title. */
  settings?: string;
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
  /** Makes the title a quiet button with a small chevron (Today uses it to open other days). */
  onDayTime?: () => void;
};

/**
 * Every screen's header. The top line, title line, and day line have fixed heights,
 * so titles and day lines sit at the same height on every screen.
 */
export function PageHeader({ title, back, eyebrow, aside, actions, onDayTime, settings: pageSettings }: Props) {
  const ui = useUI();
  // Settings sits beside search on every page on a phone (the tab bar has no room for it); a dot means new messages.
  const unread = useUnread();
  const gear = true;
  // Once you've given your name, the Settings button wears your initial, like an account button.
  const { data: settings } = useSettings();
  const initial = settings?.name?.trim()?.[0]?.toLocaleUpperCase() ?? null;
  // On a phone, once the big title scrolls up under the top line, a small copy of it takes the app name's place.
  const titleRef = useRef<HTMLDivElement>(null);
  const [tucked, setTucked] = useState(false);
  const small = typeof title === 'string' ? title : null;
  // Each page names the browser tab (and what a screen reader hears first): "Tasks · Doin' My Best".
  useEffect(() => {
    if (!small) return;
    const before = document.title;
    document.title = `${small} · Doin’ My Best`;
    return () => void (document.title = before);
  }, [small]);
  useEffect(() => {
    const el = titleRef.current;
    if (!el || !small || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setTucked(!e.isIntersecting && e.boundingClientRect.top < 80), {
      rootMargin: '-56px 0px 0px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [small]);
  return (
    <header className="ph">
      <div className={`ph-top${tucked ? ' titled' : ''}`}>
        {small && (
          <span className="ph-mini" aria-hidden="true">
            {small}
          </span>
        )}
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
        {/* New messages get their own button beside Settings, only while there's something new. */}
        {!!unread && (
          <Link to="/messages" className="ph-search ph-msgs" aria-label={`${unread} new ${unread === 1 ? 'message' : 'messages'}`}>
            <Icon name="mail" size={17} />
            <span className="ph-badge" aria-hidden="true">
              {unread > 9 ? '9+' : unread}
            </span>
          </Link>
        )}
        {gear && (
          <Link to="/settings" className="ph-search ph-gear" aria-label="Settings">
            {initial ? (
              <span className="ph-initial" aria-hidden="true">
                {initial}
              </span>
            ) : (
              <Icon name="settings" size={17} />
            )}

          </Link>
        )}
      </div>
      <div className="ph-body">
      <div className="ph-main">
        <div className="ph-title" ref={titleRef}>
          {typeof title === 'string' && onDayTime ? (
            <button type="button" className="title-btn" onClick={onDayTime} aria-label={`${title}. See other days`}>
              <h1 className="title">{title}</h1>
              <Icon name="chevronRight" size={16} className="title-chev" />
            </button>
          ) : typeof title === 'string' ? (
            <h1 className="title">{title}</h1>
          ) : (
            title
          )}
        </div>
        {(actions || pageSettings) && (
          <div className="ph-actions">
            {pageSettings && (
              <Link to={pageSettings} className="ph-tune" aria-label={`${small ?? 'Page'} settings`} title={`${small ?? 'Page'} settings`}>
                <Icon name="sliders" size={17} />
              </Link>
            )}
            {actions}
          </div>
        )}
      </div>
      <DayLine />
      </div>
    </header>
  );
}
