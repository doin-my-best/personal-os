import { getPrefs } from './prefs';
import { isSupporter } from './supporter';

/**
 * The app's few small sounds, made on the spot with the browser's audio engine (no sound files to download).
 * Three voices are for everyone: soft (a rounded sine), wood (a short knock), and retro (a square-wave blip).
 * Five more come with Doin' More: chime, marimba, bubble, pluck, and kalimba. Everything is off until you turn
 * it on in Settings › Experience › Sound.
 */
export type SoundStyle = 'soft' | 'wood' | 'retro' | 'chime' | 'marimba' | 'bubble' | 'pluck' | 'kalimba';
export const PAID_SOUNDS = new Set<SoundStyle>(['chime', 'marimba', 'bubble', 'pluck', 'kalimba']);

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

/** One tone: a wave, how it fades, and optionally a pitch slide. */
function tone(a: AudioContext, t: number, f: number, len: number, peak: number, type: OscillatorType, slideTo?: number, attack = 0.008) {
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + len + 0.02);
}

/** Each voice is a little recipe of tones (a body, plus the overtones that give it its character). */
function voice(a: AudioContext, style: SoundStyle, t: number, n: Note) {
  const g = n.gain ?? 0.18;
  switch (style) {
    case 'retro':
      return tone(a, t, n.f, n.len, g * 0.35, 'square');
    case 'wood':
      return tone(a, t, n.f, n.len, g, 'triangle', n.f * 0.6);
    case 'chime':
      // A small bell: the note plus a bright, slightly out-of-tune overtone that rings on.
      tone(a, t, n.f, n.len * 2.4, g * 0.8, 'sine', undefined, 0.004);
      return tone(a, t, n.f * 2.76, n.len * 1.4, g * 0.28, 'sine', undefined, 0.002);
    case 'marimba':
      // A wooden bar: warm and short, with a quick knock on top.
      tone(a, t, n.f * 0.5, n.len * 1.6, g, 'sine', undefined, 0.003);
      return tone(a, t, n.f * 2, n.len * 0.35, g * 0.25, 'sine', undefined, 0.002);
    case 'bubble':
      // A bubble rising: the pitch climbs as it pops.
      return tone(a, t, n.f * 0.55, n.len * 1.2, g * 0.9, 'sine', n.f * 1.25, 0.006);
    case 'pluck':
      // A plucked string: bright at first, then mellowing quickly.
      tone(a, t, n.f * 0.5, n.len * 2, g * 0.7, 'triangle', n.f * 0.495, 0.002);
      return tone(a, t, n.f, n.len * 0.5, g * 0.3, 'sawtooth', undefined, 0.002);
    case 'kalimba':
      // A thumb piano: a soft tine with a high glassy partial.
      tone(a, t, n.f * 0.75, n.len * 2.2, g * 0.85, 'sine', undefined, 0.003);
      return tone(a, t, n.f * 0.75 * 5.4, n.len * 0.4, g * 0.12, 'sine', undefined, 0.001);
    default:
      return tone(a, t, n.f, n.len, g, 'sine');
  }
}

/** Your sound style, unless it's a supporter voice and you're not a supporter (then the soft one plays). */
const styleNow = (asked?: SoundStyle) => {
  const s = asked ?? (getPrefs().soundStyle as SoundStyle);
  return PAID_SOUNDS.has(s) && !isSupporter() && !asked ? 'soft' : s;
};

function play(notes: Note[], asked?: SoundStyle) {
  const a = audio();
  if (!a) return;
  const style = styleNow(asked);
  const t0 = a.currentTime + 0.01;
  for (const n of notes) voice(a, style, t0 + n.at, n);
}

/** A soft tick: something's done. */
export const tick = (style?: SoundStyle) => play([{ f: styleNow(style) === 'wood' ? 900 : 1320, at: 0, len: 0.09 }], style);

/** A gentle three-note chime: today is clear. */
export const chime = (style?: SoundStyle) =>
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
