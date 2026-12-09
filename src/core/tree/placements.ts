import type Mtk from 'gi://Mtk';

import type { Fork } from './fork.js';
import type { Leaf } from './leaf.js';
import type { Layout } from './node.js';

/** What measuring reads from outside the tree. */
export type LayoutSource = Omit<Layout, 'place' | 'restack'>;

/** Keeps what measuring decided, until it is put on screen. */
export class Placements implements Layout {
    /** Each window's latest place, in the order the windows were first placed. */
    readonly windows = new Map<WindowId, Mtk.Rectangle>();

    /** The leaves whose tab bars need placing, once per measure. */
    readonly leaves: Array<Leaf> = [];

    constructor(private readonly source: LayoutSource) {}

    get gap_inner() {
        return this.source.gap_inner;
    }

    get gap_inner_half() {
        return this.source.gap_inner_half;
    }

    tab_height() {
        return this.source.tab_height();
    }

    manually_moved() {
        return this.source.manually_moved();
    }

    place(window: WindowId, _parent: Fork, rect: Mtk.Rectangle) {
        this.windows.set(window, rect);
    }

    restack(leaf: Leaf) {
        this.leaves.push(leaf);
    }
}
