import type Mtk from 'gi://Mtk';

import type { WindowID } from '../common/ids.js';
import type { Fork } from './fork.js';
import type { Layout } from './layout.js';

import * as movement from '../movement.js';

const { Movement } = movement;
const { DOWN, UP, LEFT, RIGHT } = Movement;

export function resize(
    layout: Layout,
    fork: Fork,
    window_id: WindowID,
    movement: movement.Movement,
    crect: Mtk.Rectangle,
) {
    const shrunk = (movement & Movement.SHRINK) !== 0;
    const horizontal = fork.is_horizontal();

    const across = horizontal ? UP | DOWN : LEFT | RIGHT;
    const toward = horizontal ? (shrunk ? LEFT : RIGHT) : shrunk ? UP : DOWN;
    const moves_split = (movement & toward) !== 0;
    const is_left = fork.left.has(window_id);

    if ((movement & across) !== 0 || is_left !== moves_split) {
        resize_fork_(layout, fork, crect, movement, shrunk);
        return;
    }

    const length = horizontal ? crect.width : crect.height;
    if (is_left) {
        readjust_fork_ratio_by_left(layout, length, fork);
    } else {
        readjust_fork_ratio_by_right(layout, length, fork, horizontal ? fork.area.width : fork.area.height);
    }
}

/** Resizes a fork in the direction that a movement requests */
function resize_fork_(layout: Layout, fork: Fork, crect: Mtk.Rectangle, mov: movement.Movement, shrunk: boolean) {
    let child = fork;
    let parent = child.parent;

    if (!parent) {
        child.lay_out(layout, child.area);
        return;
    }

    let below = fork;

    let is_left: boolean = child.left === below,
        length: number;

    while (parent !== null) {
        child = parent;
        is_left = child.left === below;

        if (child.area.contains_rect(crect)) {
            if ((mov & UP) !== 0) {
                if (shrunk) {
                    if (child.area.y + child.area.height > fork.area.y + fork.area.height) {
                        break;
                    }
                } else if (!child.is_horizontal() || !is_left) {
                    break;
                }
            } else if ((mov & DOWN) !== 0) {
                if (shrunk) {
                    if (child.area.y < fork.area.y) {
                        break;
                    }
                } else if (child.is_horizontal() || is_left) {
                    break;
                }
            } else if ((mov & LEFT) !== 0) {
                if (shrunk) {
                    if (child.area.x + child.area.width > fork.area.x + fork.area.width) {
                        break;
                    }
                } else if (!child.is_horizontal() || !is_left) {
                    break;
                }
            } else if ((mov & RIGHT) !== 0) {
                if (shrunk) {
                    if (child.area.x < fork.area.x) {
                        break;
                    }
                } else if (!child.is_horizontal() || is_left) {
                    break;
                }
            }
        }

        below = child;
        parent = child.parent;
    }

    if (child.is_horizontal()) {
        length = is_left ? crect.x + crect.width - child.area.x : crect.x - child.area.x;
    } else {
        length = is_left ? crect.y + crect.height - child.area.y : child.area.height - crect.height;
    }

    child.set_ratio(length);

    child.lay_out(layout, child.area);
}

/** Readjusts the division of space between the left and right siblings of a fork */
function readjust_fork_ratio_by_left(layout: Layout, left_length: number, fork: Fork) {
    fork.set_ratio(left_length).lay_out(layout, fork.area);
}

/** Readjusts the division of space between the left and right siblings of a fork
 *
 * Determines the size of the left sibling based on the new length of the right sibling
 */
function readjust_fork_ratio_by_right(layout: Layout, right_length: number, fork: Fork, fork_length: number) {
    readjust_fork_ratio_by_left(layout, fork_length - right_length, fork);
}
