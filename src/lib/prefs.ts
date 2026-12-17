import { useSyncExternalStore } from 'react';

/**
 * Preferences kept on this device: how the app looks to you, feels, and sounds. They belong to the device rather
 * than your account (like the accessibility settings on a phone), so a big-text phone and a regular laptop can
 * differ. Applied as classes and variables on <html>, so every screen picks them up at once.
 */
export type Prefs = {
  /** Match the device's Reduce Motion, or always keep things still here. */
  motion: 'device' | 'reduce';
  textSize: 'sm' | 'md' | 'lg' | 'xl';
  bold: boolean;
  easyRead: boolean;
  contrast: boolean;
  /** Areas show their name and icon wherever their color appears, so color never carries meaning alone. */
  colorSafe: boolean;
  bigTargets: boolean;
  /** The little celebration when something's checked off. */
  finish: boolean;
  /** 0 Sunday, 1 Monday, 6 Saturday. */
  weekStart: 0 | 1 | 6;
  soundCheck: boolean;
  soundClear: boolean;
  soundStyle: 'soft' | 'wood' | 'retro' | 'chime' | 'marimba' | 'bubble' | 'pluck' | 'kalimba';
  haptics: boolean;
  /** Which screen the app opens to. */
  startScreen: '/' | '/tasks' | '/calendar' | '/notes';
  /** The area new tasks, notes, and events start in ('' for none). An area's own page still wins. */
  defaultArea: string;
};

export const DEFAULT_PREFS: Prefs = {
  motion: 'device',
  textSize: 'md',
  bold: false,
  easyRead: false,
  contrast: false,
  colorSafe: false,
  bigTargets: false,
  finish: true,
  weekStart: 0,
  soundCheck: false,
  soundClear: false,
  soundStyle: 'soft',
  haptics: true,
  startScreen: '/',
  defaultArea: '',
};

const KEY = 'dmb-prefs';
let current: Prefs = load();
const subs = new Set<() => void>();

function load(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const getPrefs = () => current;

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  current = { ...current, [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* private mode: still applies for this visit */
  }
  applyPrefs();
  subs.forEach((f) => f());
}

export function usePrefs() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => current,
  );
}

const ZOOM = { sm: 0.92, md: 1, lg: 1.1, xl: 1.22 } as const;

/** Puts the preferences on <html>. Called once at startup and after every change. */
export function applyPrefs() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const p = current;
  root.classList.toggle('pref-reduce-motion', p.motion === 'reduce');
  root.classList.toggle('pref-bold', p.bold);
  root.classList.toggle('pref-easy-read', p.easyRead);
  root.classList.toggle('pref-contrast', p.contrast);
  root.classList.toggle('pref-color-safe', p.colorSafe);
  root.classList.toggle('pref-big-targets', p.bigTargets);
  root.style.setProperty('--pref-zoom', String(ZOOM[p.textSize]));
}

/** True when motion should stay still: the device asks for it, or you chose it here. Use this instead of the media query. */
export const reducedMotion = () =>
  typeof window !== 'undefined' && (current.motion === 'reduce' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
