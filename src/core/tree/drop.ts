import type { MonitorWorkspaceID } from '../common/ids.js';
import type { ShatterWindow } from '../windows/shatter_window.js';
import type { Layout } from './layout.js';
import type { MoveBy } from './placement.js';

import { nearest_side, Side } from '../geom.js';
import { type Direction, direction_of, orientation_of, should_swap } from './placement.js';

export interface DropPort {
    move(window: ShatterWindow, target: ShatterWindow, move_by: MoveBy): void;
    create_stack(target: ShatterWindow): void;
    leave_stack(window: ShatterWindow, direction: Direction): void;
    beside_stack(window: ShatterWindow, target: ShatterWindow, direction: Direction): void;
    into_tree(window: ShatterWindow, place: MonitorWorkspaceID): void;
}

export interface Landing {
    pointer: [x: number, y: number];
    pointer_place: MonitorWorkspaceID;
    /** Topmost first */
    under_pointer: Iterable<ShatterWindow>;
    has_tree: boolean;
    on_different_monitor: boolean;
}

export class Drop {
    constructor(private readonly port: DropPort) {}

    land(layout: Layout, window: ShatterWindow, landing: Landing, stacking_with_mouse: boolean) {
        const { pointer, pointer_place } = landing;

        const over_itself = window.frame().contains_point(...pointer);
        if (landing.on_different_monitor && !over_itself) {
            this.port.into_tree(window, pointer_place);
            return;
        }

        const fork = window.leaf?.parent;
        if (!fork) return;

        let target: ShatterWindow | null = null;
        for (const found of landing.under_pointer) {
            if (found !== window && found.leaf !== null) {
                target = found;
                break;
            }
        }
        target ??= fork.sibling_of(window);

        if (!landing.has_tree) {
            this.port.into_tree(window, pointer_place);
        } else if (target) {
            this.onto(layout, window, target, pointer, stacking_with_mouse);
        } else {
            fork.lay_out(layout, fork.area);
            this.port.into_tree(window, pointer_place);
        }
    }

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

        const direction = direction_of(side);
        const turn = () => {
            fork.set_orientation(orientation_of(side));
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
            this.port.move(window, target, { side });
            turn();
        } else {
            this.port.move(window, target, { side });
        }
    }
}
