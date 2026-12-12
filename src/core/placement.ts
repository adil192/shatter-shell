import type { EdgeSide } from './movement.js';

import { Side } from './geom.js';
import { Orientation } from './orientation.js';

export enum Direction {
    Left,
    Up,
    Right,
    Down,
}

/** How a fork turns to hold a window on this side of another */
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

export function swaps(is_left: boolean, direction: Direction): boolean {
    return is_left
        ? direction === Direction.Right || direction === Direction.Down
        : direction === Direction.Left || direction === Direction.Up;
}
