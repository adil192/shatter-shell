import type Mtk from 'gi://Mtk';

import type { NodeLeaf } from './node.js';

/**
 * An interface for a window.
 */
export interface ShatterWindow {
    readonly id: WindowId;

    leaf: NodeLeaf | null;

    minimum_size(): [number, number];

    frame(): Mtk.Rectangle;
}
