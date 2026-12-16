import type { MoveByCursor } from './forest.js';
import type { Fork } from './fork.js';
import type { Leaf } from './leaf.js';
import type { EdgeSide } from './movement.js';

import { Side } from './geom.js';
import { Orientation } from './orientation.js';

export enum Direction {
    Left,
    Up,
    Right,
    Down,
}

/** How a window dropped on this side of its target goes beside it */
export function placement_of(side: EdgeSide): MoveByCursor {
    switch (side) {
        case Side.LEFT:
            return { orientation: Orientation.HORIZONTAL, swap: true };
        case Side.RIGHT:
            return { orientation: Orientation.HORIZONTAL, swap: false };
        case Side.TOP:
            return { orientation: Orientation.VERTICAL, swap: true };
        case Side.BOTTOM:
            return { orientation: Orientation.VERTICAL, swap: false };
    }
}

export function direction_of(placement: MoveByCursor): Direction {
    if (placement.orientation === Orientation.HORIZONTAL) return placement.swap ? Direction.Left : Direction.Right;
    return placement.swap ? Direction.Up : Direction.Down;
}

export function should_swap(fork: Fork, leaf: Leaf, direction: Direction): boolean {
    return fork.left.inner === leaf
        ? direction === Direction.Right || direction === Direction.Down
        : direction === Direction.Left || direction === Direction.Up;
}
