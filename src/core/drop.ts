import type { MoveBy } from './forest.js';
import type { Layout } from './layout.js';
import type { ShatterWindow } from './shatter_window.js';

import { nearest_side, Side } from './geom.js';
import { type Direction, direction_of, placement_of, should_swap } from './placement.js';

export interface DropPort {
    move(window: ShatterWindow, target: ShatterWindow, move_by: MoveBy): void;
    create_stack(target: ShatterWindow): void;
    leave_stack(window: ShatterWindow, direction: Direction): void;
    beside_stack(window: ShatterWindow, target: ShatterWindow, direction: Direction): void;
}

export class Drop {
    constructor(private readonly port: DropPort) {}

    onto(
        layout: Layout,
        window: ShatterWindow,
        target: ShatterWindow,
        pointer: [x: number, y: number],
        stacking_with_mouse: boolean,
    ) {
        const target_leaf = target.leaf;
        const fork = target_leaf?.parent;
        if (!target_leaf || !fork) return;

        const in_stack = window.leaf?.tabbed ?? false;
        const same_stack = in_stack && window.leaf === target_leaf;
        const unstacked_sibling = !in_stack && window.leaf?.parent === fork;

        const area = unstacked_sibling ? fork.area : target.frame();
        const side = nearest_side(pointer, area, stacking_with_mouse).side;

        if (side === Side.CENTER) {
            if (same_stack) {
                fork.lay_out(layout, fork.area);
                return;
            }
            if (!target_leaf.tabbed) this.port.create_stack(target);
            this.port.move(window, target, { auto: 0 });
            return;
        }

        const placement = placement_of(side);
        const direction = direction_of(placement);
        const turn = () => {
            fork.set_orientation(placement.orientation);
            if (window.leaf && should_swap(fork, window.leaf, direction)) fork.swap_branches();
            fork.lay_out(layout, fork.area);
        };

        if (target_leaf.tabbed) {
            if (same_stack) this.port.leave_stack(window, direction);
            else if (unstacked_sibling) turn();
            else this.port.beside_stack(window, target, direction);
        } else if (unstacked_sibling) {
            turn();
        } else if (fork.is_root && fork.right === null) {
            this.port.move(window, target, placement);
            turn();
        } else {
            this.port.move(window, target, placement);
        }
    }
}
