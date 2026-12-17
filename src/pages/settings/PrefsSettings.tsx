import { useState } from 'react';
import { type Prefs, setPref, usePrefs } from '../../lib/prefs';
import { AreaChips } from '../../components/AreaPick';
import { chime, tick } from '../../lib/sound';
import { Link } from 'react-router-dom';
import { slug } from '../../lib/settingsSearch';
import { Icon } from '../../components/Icon';
import { useSupporter } from '../../lib/supporter';

/** Appearance as a short menu: each row says what you've got now. */
/** Date & Time: how dates and times are written, and your time zone. */
/**
 * Settings that live on this device (see lib/prefs), plus rows that are planned but not built yet ("Soon").
 * Each page is a list of groups; each row either changes a preference right away or says what's coming.
 */
export type PrefRow =
  | { kind: 'switch'; pref: BoolPref; label: string; note?: string }
  | { kind: 'seg'; pref: SegPref; label: string; note?: string; options: [string | number, string, boolean?][] }
  | { kind: 'soon'; label: string; note: string }
  | { kind: 'area'; label: string; note?: string }
  | { kind: 'info'; label: string; note?: string; value: () => string };

export type BoolPref = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];

export type SegPref = Exclude<keyof Prefs, BoolPref>;

export type PrefPage = { lead: string; device?: boolean; groups: { h: string; rows: PrefRow[]; after?: 'soundTest' }[] };

export const deviceName = () => {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'This computer';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) && !/Edg\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  return `${os}, ${br}`;
};

export const PREF_PAGES: Record<string, PrefPage> = {
  accessibility: {
    lead: 'Make the app easier to see, read, and use.',
    device: true,
    groups: [
      {
        h: 'Motion',
        rows: [
          { kind: 'seg', pref: 'motion', label: 'Reduce motion', note: 'Turn off growing, sliding, and other movement.', options: [['device', 'Match device'], ['reduce', 'Always']] },
          { kind: 'switch', pref: 'finish', label: 'Finish moment', note: 'The little celebration when you check something off.' },
        ],
      },
      {
        h: 'Reading',
        rows: [
          { kind: 'seg', pref: 'textSize', label: 'Text size', options: [['sm', 'Smaller'], ['md', 'Default'], ['lg', 'Larger'], ['xl', 'Largest']] },
          { kind: 'switch', pref: 'bold', label: 'Bolder text', note: 'Heavier type everywhere, including the thin titles.' },
          { kind: 'switch', pref: 'easyRead', label: 'Easy-read font', note: 'Atkinson Hyperlegible, made so letters are hard to mix up.' },
        ],
      },
      {
        h: 'Seeing',
        rows: [
          { kind: 'switch', pref: 'contrast', label: 'More contrast', note: 'Darker text and stronger lines.' },
          { kind: 'switch', pref: 'colorSafe', label: 'Don’t rely on color', note: 'Areas shown only as a color also show their name.' },
          { kind: 'switch', pref: 'bigTargets', label: 'Bigger tap targets', note: 'More room around rows, checks, and buttons.' },
        ],
      },
    ],
  },
  language: {
    lead: 'Where your week starts.',
    device: true,
    groups: [
      {
        h: 'Region',
        rows: [
          { kind: 'seg', pref: 'weekStart', label: 'Week starts on', note: 'For the calendar’s weeks and month grid.', options: [[0, 'Sunday'], [1, 'Monday'], [6, 'Saturday']] },
        ],
      },
    ],
  },
  sound: {
    lead: 'A soft sound or a little buzz when you get things done.',
    device: true,
    groups: [
      {
        h: 'Sounds',
        rows: [
          { kind: 'switch', pref: 'soundCheck', label: 'Checking off a task', note: 'A soft tick when something is done.' },
          { kind: 'switch', pref: 'soundClear', label: 'Finishing your day', note: 'A gentle chime when the last thing on Today is done.' },
          {
            kind: 'seg',
            pref: 'soundStyle',
            label: 'Sound style',
            note: 'Tap one to hear it. The ones marked ✦ come with Doin’ More.',
            options: [['soft', 'Soft'], ['wood', 'Wooden'], ['retro', 'Retro'], ['chime', 'Chime', true], ['marimba', 'Marimba', true], ['bubble', 'Bubble', true], ['pluck', 'Pluck', true], ['kalimba', 'Kalimba', true]],
          },
        ],
        after: 'soundTest',
      },
      {
        h: 'Touch',
        rows: [{ kind: 'switch', pref: 'haptics', label: 'Haptics', note: 'A light buzz on checks and switches. Android only for now; iPhone browsers don’t allow it yet.' }],
      },
    ],
  },
  defaults: {
    lead: 'Where the app opens, and where new things start.',
    device: true,
    groups: [
      {
        h: 'Opening',
        rows: [{ kind: 'seg', pref: 'startScreen', label: 'Start screen', note: 'The screen you land on when you open the app.', options: [['/', 'Today'], ['/tasks', 'Tasks'], ['/calendar', 'Calendar'], ['/notes', 'Notes']] }],
      },
      {
        h: 'New things',
        rows: [
          { kind: 'area', label: 'Default area', note: 'New tasks, notes, and events start here. On an area’s own page, that area wins.' },
          { kind: 'info', label: 'Swiping a task', note: 'Right to finish it. Left for tomorrow, and keep going to pick a date.', value: () => '' },
        ],
      },
    ],
  },
};

export function PrefsSection({ id }: { id: string }) {
  const supporter = useSupporter();
  const [moreHint, setMoreHint] = useState(false);
  const page = PREF_PAGES[id];
  const prefs = usePrefs();
  // Only what works today gets a row; what's planned gathers into one quiet line at the end.
  const built = page.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.kind !== 'soon') })).filter((g) => g.rows.length);
  const later = page.groups.flatMap((g) => g.rows.filter((r) => r.kind === 'soon').map((r) => r.label.charAt(0).toLowerCase() + r.label.slice(1)));
  return (
    <>
      <p className="rough-lead">
        {page.lead}
        {page.device && <span className="pref-device"> These only apply to the phone or computer you’re using now.</span>}
      </p>
      {built.map((g) => (
        <section className="section" key={g.h} id={`group-${slug(g.h)}`}>
          <h2 className="h2">{g.h}</h2>
          <ul className="rows pref-rows" data-no-grow>
            {g.rows.map((r) => (
              <li key={r.label} id={`opt-${slug(r.label)}`} className={`pref-row${r.kind === 'seg' || r.kind === 'area' ? ' stack' : ''}`}>
                <span className="person-main">
                  <span className="row-title">
                    {r.label}
                  </span>
                  {r.note && <span className="small faint">{r.note}</span>}
                </span>
                {r.kind === 'switch' && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs[r.pref]}
                    aria-label={r.label}
                    className={`switch${prefs[r.pref] ? ' on' : ''}`}
                    onClick={() => {
                      setPref(r.pref, !prefs[r.pref]);
                      if (r.pref === 'haptics' && !prefs.haptics) navigator.vibrate?.(12);
                      if (r.pref === 'soundCheck' && !prefs.soundCheck) tick();
                      if (r.pref === 'soundClear' && !prefs.soundClear) chime();
                    }}
                  >
                    <span />
                  </button>
                )}
                {r.kind === 'seg' && (
                  <div className="seg wrap" role="radiogroup" aria-label={r.label}>
                    {r.options.map(([v, l, paid]) => (
                      <button
                        key={String(v)}
                        type="button"
                        role="radio"
                        aria-checked={prefs[r.pref] === v}
                        className={`${prefs[r.pref] === v ? 'on' : ''}${paid && !supporter ? ' paid-off' : ''}`}
                        onClick={() => {
                          // Anyone can hear a supporter sound; choosing one comes with Doin' More.
                          if (r.pref === 'soundStyle') tick(v as Prefs['soundStyle']);
                          if (paid && !supporter) return setMoreHint(true);
                          setPref(r.pref, v as never);
                        }}
                      >
                        {paid ? `✦ ${l}` : l}
                      </button>
                    ))}
                  </div>
                )}
                {r.kind === 'info' && r.value() && <span className="small muted">{r.value()}</span>}
                {r.kind === 'area' && (
                  <AreaChips value={prefs.defaultArea || null} onPick={(a) => setPref('defaultArea', a)} none={{ onNone: () => setPref('defaultArea', '') }} label="Default area" />
                )}
              </li>
            ))}
          </ul>
          {g.after === 'soundTest' && moreHint && !supporter && (
            <p className="small muted more-hint">
              That one comes with Doin’ More. <Link to="/settings/more">See what’s included</Link>
            </p>
          )}
          {g.after === 'soundTest' && (
            <div className="sound-test">
              <button type="button" className="btn ghost sm" onClick={() => tick()}>
                <Icon name="check" size={14} /> Play the tick
              </button>
              <button type="button" className="btn ghost sm" onClick={() => chime()}>
                <Icon name="sparkle" size={14} /> Play the chime
              </button>
            </div>
          )}
        </section>
      ))}
      {later.length > 0 && (
        <p className="small faint pref-later">
          Coming later: {later.length > 1 ? `${later.slice(0, -1).join(', ')}${later.length > 2 ? ',' : ''} and ${later[later.length - 1]}` : later[0]}.
        </p>
      )}
    </>
  );
}
