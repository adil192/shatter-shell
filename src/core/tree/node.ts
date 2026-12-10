import Mtk from 'gi://Mtk';

import type { Fork, ForkJson } from './fork.js';
import type { Leaf, LeafJson } from './leaf.js';

/** A node of a tree: a fork, which splits its area between two nodes, or a leaf, which holds windows */
export type Node = Fork | Leaf;

export interface Layout {
    readonly gap_inner: number;

    readonly gap_inner_half: number;

    tab_height(): number;

    manually_moved(): boolean;

    place(window: WindowId, parent: Fork, rect: Mtk.Rectangle): void;

    restack(leaf: Leaf, parent: Fork): void;
}

export type NodeJson = ForkJson | LeafJson;
