import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Puts a sheet or dialog straight onto the page's body. Anything inside a screen that's sliding or growing in
 * would otherwise be placed against that screen instead of the window, and could open far off where you're
 * looking (say, a countdown at the bottom of a long Today).
 */
export const toBody = (node: ReactNode) => createPortal(node, document.body);
