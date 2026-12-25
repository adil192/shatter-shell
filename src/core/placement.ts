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

export function orientation_of(side: EdgeSide): Orientation {
    return side === Side.LEFT || side === Side.RIGHT ? Orientation.HORIZONTAL : Orientation.VERTICAL;
}

export function direction_of(side: EdgeSide): Direction {
    switch (side) {
        case Side.LEFT:
            return Direction.Left;
        case Side.RIGHT:
            return Direction.Right;
        case Side.TOP:
            return Direction.Up;
        case Side.BOTTOM:
            return Direction.Down;
    }
}

export function should_swap(fork: Fork, leaf: Leaf, direction: Direction): boolean {
    return fork.left.inner === leaf
        ? direction === Direction.Right || direction === Direction.Down
        : direction === Direction.Left || direction === Direction.Up;
}
