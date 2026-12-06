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

  const hf = FONTS[h] ?? FONTS.quicksand;
  const bf = BODY_FONTS[b] ?? BODY_FONTS.inter;

  return (
    <div className="fontpick">
      <div className="fp-preview" aria-label="Preview">
        <div className="fp-eyebrow" style={{ fontFamily: hf.family, fontWeight: hf.small }}>
          Saturday
        </div>
        <div className="fp-title" style={{ fontFamily: hf.family, fontWeight: hf.title }}>
          December 5
        </div>
        <div className="fp-line" aria-hidden="true">
          <span className="fp-fill" />
          <span className="fp-dot" />
          <span className="fp-time" style={{ fontFamily: hf.family, fontWeight: hf.small }}>
            2:40 PM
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
          <button key={k} type="button" role="radio" aria-checked={h === k} className={`fp-tile${h === k ? ' on' : ''}`} onClick={() => pickHeading(k)}>
            <span className="fp-aa heading" style={{ fontFamily: FONTS[k].family, fontWeight: FONTS[k].title }}>
              Aa
            </span>
            <span className="fp-name" style={{ fontFamily: FONTS[k].family, fontWeight: FONTS[k].small }}>
              {FONTS[k].label}
            </span>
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
