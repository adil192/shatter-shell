import type { MoveBy } from './forest.js';
import type { Fork } from './fork.js';
import type { Layout } from './layout.js';
import type { Node, NodeLeaf } from './node.js';
import type { ShatterWindow } from './shatter_window.js';

import { nearest_side, Side } from './geom.js';
import { type Direction, direction_of, placement_of, swaps } from './placement.js';

export type StackPlace = [fork: Fork, branch: Node<NodeLeaf>, is_left: boolean];

export interface DropPort {
    move(window: WindowID, target: WindowID, placement: MoveBy): void;
    create_stack(target: WindowID): void;
    leave_stack(window: WindowID, stack: StackPlace, direction: Direction): void;
    beside_stack(window: WindowID, stack: StackPlace, direction: Direction): void;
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
        const fork = target.leaf?.parent ?? null;
        if (!fork) return;

        const in_stack = stack_of(window) !== null;
        const same_stack = in_stack && stack_of(window) === stack_of(target);
        const sibling = window.leaf?.parent === fork;

        // Beside its sibling, a window that isn't stacked takes a side of their fork
        const area = !in_stack && sibling ? fork.area : target.frame();
        const side = nearest_side(pointer, area, stacking_with_mouse).side;

        if (side === Side.CENTER) {
            if (same_stack) {
                fork.lay_out(layout, fork.area);
                return;
            }
            if (stack_of(target) === null) this.port.create_stack(target.id);
            this.port.move(window.id, target.id, { auto: 0 });
            return;
        }

        const placement = placement_of(side);
        const direction = direction_of(placement);
        const turn = () => {
            fork.set_orientation(placement.orientation);
            if (swaps(fork.left.is_window(window.id), direction)) fork.swap_branches();
            fork.lay_out(layout, fork.area);
        };

        const stack = stack_in(fork, target.id);
        if (stack) {
            if (same_stack) {
                this.port.leave_stack(window.id, stack, direction);
                return;
            }
            if (stack_of(target) !== null) {
                if (sibling && !in_stack) turn();
                else this.port.beside_stack(window.id, stack, direction);
                return;
            }
        } else if (sibling && !in_stack) {
            turn();
            return;
        } else if (fork.is_root && fork.right === null) {
            this.port.move(window.id, target.id, placement);
            turn();
            return;
        }

        this.port.move(window.id, target.id, placement);
    }
}

function stack_of(window: ShatterWindow): number | null {
    return window.leaf?.idx ?? null;
}

function stack_in(fork: Fork, window: WindowID): StackPlace | null {
    if (fork.left.is_in_stack(window)) return [fork, fork.left, true];
    if (fork.right?.is_in_stack(window)) return [fork, fork.right, false];
    return null;
}
