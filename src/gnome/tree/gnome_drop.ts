import type Mtk from 'gi://Mtk';

import type { MoveByCursor } from '../../core/tree/forest.js';
import type { Ext } from '../../extension.js';
import type { GnomeForest } from './gnome_forest.js';

import { type Direction, drop_action, drop_placement, swaps } from '../../core/tree/placement.js';
import { GShatterWindow } from '../windows/g_shatter_window.js';

/** Tiles a window where it was dropped */
export class GnomeDrop {
    constructor(private readonly ext: Ext) {}

    /** Performed when a window that has been dropped is destined to be tiled
     *
     * ## Implementation Notes
     *
     * - If the window is dropped onto a window, tile onto it
     * - If no window is present, tile onto the monitor
     */
    on_drop(at: GnomeForest, win: GShatterWindow, via_overview: boolean = false) {
        const { ext } = this;
        const [cursor, monitor] = ext.gnome_monitors.cursor_status();
        const workspace = ext.gnome_workspaces.active_workspace();

        if (win.frame().contains_rect(cursor)) {
            via_overview = false;
        }

        const attach_mon = () => {
            const attach_to = at.largest_on_workspace(monitor, workspace);
            if (attach_to) {
                at.attach_to_window(attach_to, win, { auto: 0 });
            } else {
                at.attach_to_monitor(win, [monitor, workspace], ext.settings.get_smart_gaps());
            }
        };

        if (via_overview) {
            at.detach_window(win);
            attach_mon();
            return;
        }

        let attach_to = null;
        for (const found of ext.gnome_windows.windows_at_pointer(cursor, monitor, workspace)) {
            if (found != win && found.leaf !== null) {
                attach_to = found;
                break;
            }
        }

        const fork = at.get_parent_fork(win);
        if (!fork) return;

        const windowless = at.largest_on_workspace(monitor, workspace) === null;

        // If it appears to not be attaching to anything, assume we are attaching to its sibling
        if (attach_to === null) {
            const left = fork.left.lone_window();
            const right = fork.right?.lone_window() ?? null;
            if (left && right) {
                attach_to = GShatterWindow.of(left.id === win.id ? right : left);
            } else if (!windowless) {
                at.tile(fork, fork.area);
            }
        }

        if (windowless) {
            at.detach_window(win);
            at.attach_to_monitor(win, [monitor, workspace], ext.settings.get_smart_gaps());
        } else if (attach_to) {
            this.place_or_stack(at, win, attach_to, cursor);
        } else {
            at.detach_window(win);
            attach_mon();
        }
    }

    private place_or_stack(
        at: GnomeForest,
        win: GShatterWindow,
        attach_to: GShatterWindow,
        cursor: Mtk.Rectangle,
    ): boolean {
        const { ext } = this;
        const fork = at.get_parent_fork(attach_to);
        if (!fork) return true;

        const sibling = at.windows_are_siblings(win, attach_to) !== null;

        // Beside its sibling, a window that isn't stacked takes a side of their fork
        const area: Mtk.Rectangle = win.stack === null && sibling ? fork.area : attach_to.meta.get_frame_rect();
        const placement = drop_placement(area, [cursor.x, cursor.y], ext.settings.get_stacking_with_mouse());
        const stack = at.find_stack(attach_to);

        const action = drop_action({
            placement,
            target_stacked: stack !== null,
            target_in_stack: attach_to.stack !== null,
            same_stack: win.stack !== null && win.stack === attach_to.stack,
            in_stack: win.stack !== null,
            sibling,
            lone_tree: fork.is_root && fork.right === null,
        });

        const turn = (placement: MoveByCursor, direction: Direction) => {
            fork.set_orientation(placement.orientation);
            if (swaps(fork.left.lone_window()?.id === win.id, direction)) fork.swap_branches();
            at.tile(fork, fork.area);
        };

        switch (action.kind) {
            case 'move_from_stack':
                if (stack) ext.gnome_tiling_mode.move_from_stack(stack, win, action.direction, true);
                return true;
            case 'move_alongside_stack':
                if (stack) ext.gnome_tiling_mode.move_alongside_stack(stack, win, action.direction);
                return true;
            case 'swap':
                turn(action.placement, action.direction);
                return true;
            case 'attach_and_swap':
                at.detach_window(win);
                at.attach_to_window(attach_to, win, action.placement);
                turn(action.placement, action.direction);
                return true;
            case 'retile':
                at.tile(fork, fork.area);
                return true;
            case 'stack':
                if (attach_to.stack === null) at.create_stack(attach_to);
                at.detach_window(win);
                return at.attach_to_window(attach_to, win, { auto: 0 });
            case 'attach':
                at.detach_window(win);
                return at.attach_to_window(attach_to, win, action.placement);
        }
    }
}
