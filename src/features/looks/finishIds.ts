import type { FinishStyle } from '../../settings';

/** Finish moments that come with Doin' More. */
export const SUPPORTER_FINISHES = new Set<FinishStyle>(['sparkle', 'stamp', 'wave', 'firework']);

/** The buzz each finish makes, where the phone allows it (a number is one buzz; a list is buzz, rest, buzz). */
export const FINISH_BUZZ: Record<FinishStyle, number | number[]> = {
  pop: 10,
  confetti: [8, 40, 8],
  ripple: 14,
  bloom: [6, 30, 10],
  sparkle: [5, 35, 5, 35, 5],
  stamp: 24,
  wave: [4, 20, 6, 20, 8],
  firework: [8, 50, 6, 30, 14],
};
