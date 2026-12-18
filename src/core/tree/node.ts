import type Mtk from 'gi://Mtk';

import type { WindowID } from '../common/ids.js';
import type { ShatterWindow } from '../windows/shatter_window.js';
import type { Fork, ForkJson } from './fork.js';
import type { Layout } from './layout.js';
import type { Leaf, LeafJson } from './leaf.js';

/** Either side of a fork */
export type Branch = Fork | Leaf;

export type NodeJson = ForkJson | LeafJson;

/** A node of a tree: a fork, which splits its area between two nodes, or a leaf, which holds windows */
export abstract class Node {
    parent: Fork | null = null;

    is_leaf(): this is Leaf {
        return false;
    }

    /** Whether this is the leaf that holds the window */
    has(_window_id: WindowID): this is Leaf {
        return false;
    }

    /** The windows of every leaf at or below this node */
    abstract windows_below(): Iterable<ShatterWindow>;

    /** The smallest size this node can have */
    abstract minimum_size(layout: Layout): [number, number];

    /** Moves this node's windows into the area */
    abstract lay_out(layout: Layout, area: Mtk.Rectangle): void;

    abstract toJson(): NodeJson;
}
