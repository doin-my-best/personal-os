import { useEffect, useState } from 'react';
import { BODY_FONTS, type BodyFont, FONTS, type HeaderFont, applyBodyFont, applyFont } from '../settings';
import './font-picker.css';

/**
 * Pick the heading and body fonts with a live preview of the app's look above two rows of tiles.
 * A tap previews and saves at once; the whole app follows right away.
 */
export function FontPicker({ heading, body, onSave }: { heading: HeaderFont; body: BodyFont; onSave: (v: { headerFont?: HeaderFont; bodyFont?: BodyFont }) => void }) {
  const [h, setH] = useState<HeaderFont>(heading);
  const [b, setB] = useState<BodyFont>(body);
  useEffect(() => setH(heading), [heading]);
  useEffect(() => setB(body), [body]);

  const pickHeading = (k: HeaderFont) => {
    setH(k);
    applyFont(k);
    try {
      localStorage.setItem('pos-font', k);
    } catch {}
    onSave({ headerFont: k });
  };
  const pickBody = (k: BodyFont) => {
    setB(k);
    applyBodyFont(k);
    try {
      localStorage.setItem('pos-body-font', k);
    } catch {}
    onSave({ bodyFont: k });
  };

  // The preview reads like the top of Today, today: the real weekday, date, and time.
  const now = new Date();
  const weekday = now.toLocaleDateString(undefined, { weekday: 'long' });
  const date = now.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  const time = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  const hf = FONTS[h] ?? FONTS.quicksand;
  const bf = BODY_FONTS[b] ?? BODY_FONTS.inter;

  return (
    <div className="fontpick">
      <div className="fp-preview" aria-label="Preview" style={{ '--display-scale': hf.scale ?? 1, '--display-fit': hf.fit ?? 1 } as React.CSSProperties}>
        <div className="fp-eyebrow" style={{ fontFamily: hf.family, fontWeight: hf.small }}>
          {weekday}
        </div>
        <div className="fp-title" style={{ fontFamily: hf.family, fontWeight: hf.title }}>
          {date}
        </div>
        <div className="fp-line" aria-hidden="true">
          <span className="fp-fill" />
          <span className="fp-dot" />
          <span className="fp-time" style={{ fontFamily: hf.family, fontWeight: hf.small }}>
            {time}
          </span>
        </div>
        <div className="fp-body" style={{ fontFamily: bf.family }}>
          <div className="fp-h2" style={{ fontFamily: hf.family, fontWeight: hf.small }}>
            Today
          </div>
          <div className="fp-task">
            <span className="fp-check" />
            <span>Send the brochure proofs</span>
          </div>
          <p>Notes, tasks, and everything you type use the body font. Headings and labels use the heading font.</p>
        </div>
      </div>

      <h3 className="fp-label">Headings</h3>
      <div className="fp-row" role="radiogroup" aria-label="Heading font">
        {(Object.keys(FONTS) as HeaderFont[]).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={h === k}
            className={`fp-tile${h === k ? ' on' : ''}`}
            style={{ '--display-fit': FONTS[k].fit ?? 1 } as React.CSSProperties}
            onClick={() => pickHeading(k)}
          >
            <span className="fp-aa heading" style={{ fontFamily: FONTS[k].family, fontWeight: FONTS[k].title }}>
              Aa
            </span>
            {/* The name stays in the everyday font so long names in wide faces can't spill; the Aa shows the face. */}
            <span className="fp-name">{FONTS[k].label}</span>
          </button>
        ))}
      </div>

      <h3 className="fp-label">Body</h3>
      <div className="fp-row" role="radiogroup" aria-label="Body font">
        {(Object.keys(BODY_FONTS) as BodyFont[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={b === k} className={`fp-tile${b === k ? ' on' : ''}`} onClick={() => pickBody(k)}>
            <span className="fp-aa" style={{ fontFamily: BODY_FONTS[k].family }}>
              Aa
            </span>
            <span className="fp-name" style={{ fontFamily: BODY_FONTS[k].family }}>
              {BODY_FONTS[k].label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
