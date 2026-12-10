import type { ShatterWindow } from '../windows/shatter_window.js';
import type { Forest } from './forest.js';
import type { Fork } from './fork.js';

import { Leaf } from './leaf.js';
import { Orientation } from './orientation.js';
import { Direction } from './placement.js';

/**
 * Puts `window` in a leaf of its own beside `stack`, which is a branch of `fork`, on the side of
 * `direction`
 */
export function put_beside_stack(
    forest: Forest,
    fork: Fork,
    stack: Leaf,
    is_left: boolean,
    window: ShatterWindow,
    direction: Direction,
) {
    const horizontal = direction === Direction.Left || direction === Direction.Right;
    const after = direction === Direction.Right || direction === Direction.Down;
    const leaf = new Leaf(window);

    let turned = fork;
    if (fork.right) {
        turned = after
            ? forest.create_fork(stack, leaf, fork.area, fork.tree)
            : forest.create_fork(leaf, stack, fork.area, fork.tree);
        if (is_left) {
            fork.left = turned;
        } else {
            fork.right = turned;
        }
    } else if (after) {
        fork.right = leaf;
    } else {
        fork.right = fork.left;
        fork.left = leaf;
    }

    turned.set_orientation(horizontal ? Orientation.HORIZONTAL : Orientation.VERTICAL);
}

/**
 * Moves a window of `stack`, a branch of `fork`, in a direction. Left and right move its tab, and it
 * leaves the stack at its end, or always when `leave`. Up and down always leave. A window that
 * leaves goes beside the stack. Says whether it left.
 */
export function move_in_stack(
    forest: Forest,
    fork: Fork,
    stack: Leaf,
    is_left: boolean,
    window: ShatterWindow,
    direction: Direction,
    leave: boolean,
): boolean {
    let left_stack: boolean;
    if (leave || direction === Direction.Up || direction === Direction.Down) {
        stack.remove(window.id);
        left_stack = true;
    } else if (direction === Direction.Left) {
        left_stack = !stack.move_left(window.id);
    } else {
        left_stack = !stack.move_right(window.id);
    }

    if (left_stack) put_beside_stack(forest, fork, stack, is_left, window, direction);
    return left_stack;
}
