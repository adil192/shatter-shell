import type Mtk from 'gi://Mtk';

import type { Leaf } from '../tree/leaf.js';

/**
 * An interface for a window.
 */
export interface ShatterWindow {
    readonly id: WindowId;

    leaf: Leaf | null;

    minimum_size(): [number, number];

    frame(): Mtk.Rectangle;
}
