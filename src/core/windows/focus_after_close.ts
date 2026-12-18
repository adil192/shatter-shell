import type { WindowID } from '../common/ids.js';
import type { Leaf } from '../tree/leaf.js';
import type { ShatterWindow } from './shatter_window.js';

/**
 * The window to focus after a window of a tabbed leaf closes, so that the focus stays in the leaf,
 * or null to leave the focus where it goes.
 *
 * `leaf` was the closed window's, and has already let it go. `current` is the window that the focus
 * history has as focused now, if it's still managed. If the leaf still has tabs, its shown window
 * takes the focus back unless the focus is already in the leaf. If it lost its tabs, leaving one
 * window, that window takes the focus unless it already has it.
 */
export function focus_after_close(leaf: Leaf, closed: WindowID, current: ShatterWindow | null): ShatterWindow | null {
    if (current === null) return null;

    if (leaf.tabbed) return current.leaf === leaf ? null : leaf.active;

    const remaining = leaf.windows[0];
    if (remaining === undefined || remaining.id === closed || remaining.id === current.id) return null;
    return remaining;
}
