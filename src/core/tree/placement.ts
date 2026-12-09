import Mtk from 'gi://Mtk';

import type { MoveBy, MoveByCursor } from './forest.js';
import type { Fork } from './fork.js';

import { nearest_side, shortest_side, Side } from '../geom.js';
import { Orientation } from './orientation.js';

export enum Direction {
    Left,
    Up,
    Right,
    Down,
}

/** Null means into a stack with the window under the pointer */
export function drop_placement(
    area: Mtk.Rectangle,
    pointer: [x: number, y: number],
    stacking_with_mouse: boolean,
): MoveByCursor | null {
    switch (nearest_side(pointer, area, stacking_with_mouse).side) {
        case Side.LEFT:
            return { orientation: Orientation.HORIZONTAL, swap: true };
        case Side.RIGHT:
            return { orientation: Orientation.HORIZONTAL, swap: false };
        case Side.TOP:
            return { orientation: Orientation.VERTICAL, swap: true };
        case Side.BOTTOM:
            return { orientation: Orientation.VERTICAL, swap: false };
        case Side.CENTER:
            return null;
    }
}

export function direction_of(placement: MoveByCursor): Direction {
    if (placement.orientation === Orientation.HORIZONTAL) return placement.swap ? Direction.Left : Direction.Right;
    return placement.swap ? Direction.Up : Direction.Down;
}

export function swaps(is_left: boolean, direction: Direction): boolean {
    return is_left
        ? direction === Direction.Right || direction === Direction.Down
        : direction === Direction.Left || direction === Direction.Up;
}

export type DropAction =
    | { kind: 'move_from_stack'; direction: Direction }
    | { kind: 'move_alongside_stack'; direction: Direction }
    | { kind: 'swap'; placement: MoveByCursor; direction: Direction }
    | { kind: 'attach_and_swap'; placement: MoveByCursor; direction: Direction }
    | { kind: 'retile' }
    | { kind: 'stack' }
    | { kind: 'attach'; placement: MoveByCursor };

export interface Drop {
    placement: MoveByCursor | null;
    /** Whether the target is in a stack, as the tree says */
    target_stacked: boolean;
    /** Whether the target is in a stack, as its window says */
    target_in_stack: boolean;
    same_stack: boolean;
    in_stack: boolean;
    sibling: boolean;
    lone_tree: boolean;
}

export function drop_action(drop: Drop): DropAction {
    const { placement } = drop;
    if (placement === null) return drop.same_stack ? { kind: 'retile' } : { kind: 'stack' };

    const direction = direction_of(placement);

    if (drop.target_stacked) {
        if (drop.same_stack) return { kind: 'move_from_stack', direction };
        if (drop.target_in_stack) {
            return drop.sibling && !drop.in_stack
                ? { kind: 'swap', placement, direction }
                : { kind: 'move_alongside_stack', direction };
        }
    } else if (drop.sibling && !drop.in_stack) {
        return { kind: 'swap', placement, direction };
    } else if (drop.lone_tree) {
        return { kind: 'attach_and_swap', placement, direction };
    }

    return { kind: 'attach', placement };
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

export function place(fork: Fork, place_by: MoveBy) {
    if ('swap' in place_by) {
        fork.set_orientation(place_by.orientation);
        if (place_by.swap) fork.swap_branches();
    } else if ('src' in place_by) {
        place_by_keyboard(fork, place_by.src);
    }
}
