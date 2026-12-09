import { useEffect, useLayoutEffect, useRef } from 'react';
import './rolodex.css';

/*
 * A Rolodex for People: a swipeable band of letters (by last name) that stays at the top while the list scrolls.
 * Tap a letter, or swipe the band and let it settle, and the list jumps there; scroll the list and the band follows
 * along, keeping the current letter in the middle. Letters with no one under them stay in the band, quieter, so the
 * alphabet keeps its shape; landing on one moves on to the next letter that has someone.
 */

export const ROLODEX_LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'];

/** The letter a person files under: their last name's first letter, else their first name's, else "#". */
export function fileLetter(p: { lastName: string | null; firstName: string; name: string }) {
  const c = (p.lastName || p.firstName || p.name || '').trim().charAt(0).toLocaleUpperCase();
  const plain = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return /^[A-Z]$/.test(plain) ? plain : '#';
}

/** Last name, then first: how a Rolodex is ordered. */
export const rolodexKey = (p: { lastName: string | null; firstName: string; name: string }) =>
  `${(p.lastName || p.firstName || p.name).toLocaleLowerCase()}\u0000${p.firstName.toLocaleLowerCase()}`;

const anchorId = (l: string) => `rolo-${l === '#' ? 'other' : l}`;

/** The heading over each letter's people; the band scrolls the page to these. */
export function RolodexHeading({ letter }: { letter: string }) {
  return (
    <li className="rolo-head" id={anchorId(letter)} data-letter={letter} aria-hidden="true">
      {letter}
    </li>
  );
}

export function Rolodex({ present, current, onCurrent }: { present: Set<string>; current: string; onCurrent: (l: string) => void }) {
  const band = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // Scrolls we start ourselves (centering the band, jumping the page) aren't the person's, so they're not read back.
  const bandAuto = useRef(0);
  const pageAuto = useRef(0);
  const settle = useRef(0);
  const firstCenter = useRef(true);

  /** The nearest letter with someone under it, looking forward first. */
  const nearest = (l: string) => {
    if (present.has(l)) return l;
    const i = ROLODEX_LETTERS.indexOf(l);
    for (let d = 1; d < ROLODEX_LETTERS.length; d++) {
      const a = ROLODEX_LETTERS[i + d];
      if (a && present.has(a)) return a;
      const b = ROLODEX_LETTERS[i - d];
      if (b && present.has(b)) return b;
    }
    return l;
  };

  const bandBottom = () => wrap.current?.getBoundingClientRect().bottom ?? 0;

  const jump = (l: string) => {
    const to = nearest(l);
    const head = document.getElementById(anchorId(to));
    onCurrent(to);
    if (!head) return;
    pageAuto.current = Date.now();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Measured as it will be once pinned to the top (its own height), not where it sits before the page scrolls.
    const pinned = wrap.current?.offsetHeight ?? 0;
    window.scrollTo({ top: head.getBoundingClientRect().top + window.scrollY - pinned - 2, behavior: reduce ? 'auto' : 'smooth' });
  };

  // Keep the current letter in the middle of the band.
  useLayoutEffect(() => {
    const el = band.current;
    const chip = el?.querySelector<HTMLElement>(`[data-l="${CSS.escape(current)}"]`);
    if (!el || !chip) return;
    bandAuto.current = Date.now();
    const left = chip.offsetLeft - el.clientWidth / 2 + chip.offsetWidth / 2;
    el.scrollTo({ left, behavior: firstCenter.current ? 'auto' : 'smooth' });
    firstCenter.current = false;
  }, [current]);

  // As the list scrolls, the band follows: the current letter is the last heading that has passed under the band.
  useEffect(() => {
    let raf = 0;
    const spy = () => {
      raf = 0;
      if (Date.now() - pageAuto.current < 700) return;
      const line = bandBottom() + 8;
      let at = '';
      for (const h of document.querySelectorAll<HTMLElement>('.rolo-head')) {
        if (h.getBoundingClientRect().top <= line) at = h.dataset.letter ?? at;
        else break;
      }
      if (!at) at = document.querySelector<HTMLElement>('.rolo-head')?.dataset.letter ?? '';
      if (at && at !== current) onCurrent(at);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(spy);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [current, onCurrent]);

  // Swiping the band: once it settles, the letter in the middle is where the list goes.
  const onBandScroll = () => {
    if (Date.now() - bandAuto.current < 500) return;
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const el = band.current;
      if (!el) return;
      const mid = el.getBoundingClientRect().left + el.clientWidth / 2;
      let best: HTMLElement | null = null;
      let bestD = Infinity;
      for (const c of el.querySelectorAll<HTMLElement>('[data-l]')) {
        const r = c.getBoundingClientRect();
        const d = Math.abs(r.left + r.width / 2 - mid);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      const l = best?.dataset.l;
      if (l && l !== current) jump(l);
      else if (l && !present.has(l)) jump(l);
    }, 140);
  };

  return (
    <div className="rolo" ref={wrap}>
      <div className="rolo-band" ref={band} onScroll={onBandScroll} role="toolbar" aria-label="Jump to a letter">
        <span className="rolo-pad" aria-hidden="true" />
        {ROLODEX_LETTERS.map((l) => (
          <button
            key={l}
            type="button"
            data-l={l}
            className={`rolo-chip${l === current ? ' sel' : ''}${present.has(l) ? '' : ' empty'}`}
            aria-label={l === '#' ? 'Other names' : `Last names starting with ${l}`}
            aria-current={l === current ? 'true' : undefined}
            onClick={() => jump(l)}
          >
            {l}
          </button>
        ))}
        <span className="rolo-pad" aria-hidden="true" />
      </div>
    </div>
  );
}
