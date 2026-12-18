import Mtk from 'gi://Mtk';

import type { EdgeSide } from '../movement.js';
import type { Fork } from './fork.js';
import type { Leaf } from './leaf.js';

import { shortest_side, Side } from '../geom.js';
import { Orientation } from './orientation.js';

interface MoveBySide {
    side: EdgeSide;
}

interface MoveByKeyboard {
    src: Mtk.Rectangle;
}

interface MoveByAuto {
    auto: 0;
}

export type MoveBy = MoveBySide | MoveByKeyboard | MoveByAuto;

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
    return fork.left === leaf
        ? direction === Direction.Right || direction === Direction.Down
        : direction === Direction.Left || direction === Direction.Up;
}

function halves(fork: Fork): [Mtk.Rectangle, Mtk.Rectangle] {
    const { x, y, width, height } = fork.area;

    return fork.is_horizontal()
        ? [
              new Mtk.Rectangle({ y, height, width: width / 2, x: x }),
              new Mtk.Rectangle({ y, height, width: width / 2, x: x + width / 2 }),
          ]
        : [
              new Mtk.Rectangle({ x, width, height: height / 2, y: y }),
              new Mtk.Rectangle({ x, width, height: height / 2, y: y + height / 2 }),
          ];
}

/** Place a window in a fork based on where the window was originally located */
export function place_by_keyboard(fork: Fork, src: Mtk.Rectangle) {
    const from: [number, number] = [src.x + src.width / 2, src.y + src.height / 2];
    const [left, right] = halves(fork);

    if (shortest_side(from, left) < shortest_side(from, right)) fork.swap_branches();
}

/** Turns `fork` and puts its new `leaf` on `place_by`'s side */
export function place(fork: Fork, place_by: MoveBy, leaf: Leaf) {
    if ('side' in place_by) {
        fork.set_orientation(orientation_of(place_by.side));
        if (should_swap(fork, leaf, direction_of(place_by.side))) fork.swap_branches();
    } else if ('src' in place_by) {
        place_by_keyboard(fork, place_by.src);
    }
}
