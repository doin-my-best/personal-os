import { getPrefs } from './prefs';

/**
 * The app's few small sounds, made on the spot with the browser's audio engine (no sound files to download).
 * Each has three voices to go with your theme: soft (a rounded sine), wood (a short knock), and retro (a square-wave
 * blip). Everything is off until you turn it on in Settings › Appearance › Sound.
 */
let ctx: AudioContext | null = null;
const audio = () => {
  if (!ctx) {
    const A = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!A) return null;
    ctx = new A();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
};

type Note = { f: number; at: number; len: number; gain?: number };

function play(notes: Note[], style = getPrefs().soundStyle) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + 0.01;
  for (const n of notes) {
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = style === 'retro' ? 'square' : style === 'wood' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(n.f, t0 + n.at);
    if (style === 'wood') osc.frequency.exponentialRampToValueAtTime(n.f * 0.6, t0 + n.at + n.len);
    const peak = (n.gain ?? 0.18) * (style === 'retro' ? 0.35 : 1);
    g.gain.setValueAtTime(0.0001, t0 + n.at);
    g.gain.exponentialRampToValueAtTime(peak, t0 + n.at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
    osc.connect(g).connect(a.destination);
    osc.start(t0 + n.at);
    osc.stop(t0 + n.at + n.len + 0.02);
  }
}

/** A soft tick: something's done. */
export const tick = (style?: 'soft' | 'wood' | 'retro') => play([{ f: style === 'wood' || (!style && getPrefs().soundStyle === 'wood') ? 900 : 1320, at: 0, len: 0.09 }], style);

/** A gentle three-note chime: today is clear. */
export const chime = (style?: 'soft' | 'wood' | 'retro') =>
  play(
    [
      { f: 784, at: 0, len: 0.35, gain: 0.14 },
      { f: 988, at: 0.12, len: 0.35, gain: 0.13 },
      { f: 1318, at: 0.24, len: 0.6, gain: 0.12 },
    ],
    style,
  );

/** Plays the right sound when something gets done, if you've turned it on. */
export function soundForDone(clearedToday: boolean) {
  const p = getPrefs();
  if (p.soundCheck) tick();
  if (clearedToday && p.soundClear) window.setTimeout(() => chime(), p.soundCheck ? 380 : 0);
}
