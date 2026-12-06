import type { JSX } from 'react';

/**
 * Timeline styles: what the day line shows as today's plan gets done.
 *
 * Every style is driven by the same two inputs, never by individual check-offs, so checking off ten
 * small tasks at once or one big one reads the same: how much of today's plan is done, and which areas
 * that work came from.
 */

/** One area's share of what got done today. Shares sum to 1, sorted largest first, at most 4. */
export type AreaShare = { id: string; color: string; share: number };

export type StyleProps = {
  /** How much of today's plan is done, 0 to 1 (tasks only). */
  progress: number;
  /** The area mix of what got done. Empty when nothing is done yet. */
  mix: AreaShare[];
  /** Pixels of line behind the dot, so a style never draws past the start of the line. */
  room: number;
  /** True when motion should stop: reduced motion, or the person turned animation off. */
  still: boolean;
};

export type TimelineStyle = {
  id: string;
  name: string;
  /** One short line for the picker. */
  blurb: string;
  /** Extra header room this style needs above and below the line, in px (0 if it stays on the line). */
  above: number;
  below: number;
  /**
   * Drawn inside the day line's track, in a box whose RIGHT edge sits on the now-dot and whose
   * vertical center is the line. Draw behind the dot; never cover the dot itself.
   */
  Component: (props: StyleProps) => JSX.Element | null;
};
