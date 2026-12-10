import type Mtk from 'gi://Mtk';

import type { LayoutSizes } from '../layout_sizes.js';
import type { Fork } from './fork.js';

// With smart gaps on, the root of a tree that holds one branch fills its work area, without the outer gaps.

/** The area for a tree's root. */
export function area(gapped: boolean, sizes: LayoutSizes, work_area: Mtk.Rectangle): Mtk.Rectangle {
    return gapped ? work_area : sizes.outer_area(work_area);
}

/** Sets a root's gaps afresh, as smart gaps are turned on or off or its monitor changes. */
export function refit(root: Fork, enabled: boolean, sizes: LayoutSizes, work_area: Mtk.Rectangle) {
    root.smart_gapped = enabled && root.right === null;
    root.area = root.set_area(area(root.smart_gapped, sizes, work_area).copy());
    root.length_left = Math.round(root.prev_ratio * root.length());
}

/** Gives a root its outer gaps back once a window joined it as its second branch. */
export function after_join(fork: Fork, sizes: LayoutSizes, work_area: Mtk.Rectangle) {
    if (fork.right) before_split(fork, sizes, work_area);
}

/** Gives a root its outer gaps back before one of its branches is split. */
export function before_split(fork: Fork, sizes: LayoutSizes, work_area: Mtk.Rectangle) {
    if (!fork.is_root || !fork.smart_gapped) return;
    fork.smart_gapped = false;
    fork.set_area(sizes.outer_area(work_area));
}

/** Lets a root fill its work area once a window left it with one branch. */
export function after_leave(fork: Fork, enabled: boolean, work_area: Mtk.Rectangle) {
    if (!fork.is_root || !enabled || fork.right !== null) return;
    fork.set_area(work_area);
    fork.smart_gapped = true;
}
