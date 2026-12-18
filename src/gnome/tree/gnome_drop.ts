import type { MonitorWorkspaceID } from '../../core/common/ids.js';
import type { MoveBy } from '../../core/tree/placement.js';
import type { Direction } from '../../core/tree/placement.js';
import type { ShatterWindow } from '../../core/windows/shatter_window.js';
import type { Ext } from '../../ext.js';
import type { GnomeForest } from './gnome_forest.js';

import { Drop, type DropPort } from '../../core/tree/drop.js';
import { GShatterWindow } from '../windows/g_shatter_window.js';

export class GnomeDrop implements DropPort {
    private readonly drop = new Drop(this);

    constructor(
        private readonly ext: Ext,
        private readonly gnome_forest: GnomeForest,
    ) {}

    land(win: GShatterWindow, on_different_monitor: boolean) {
        const { ext } = this;
        const [cursor, monitor] = ext.gnome_monitors.cursor_status();
        const pointer_place: MonitorWorkspaceID = [monitor, ext.gnome_workspaces.active_workspace()];

        this.drop.land(
            ext.gnome_layout.layout(),
            win,
            {
                pointer: [cursor.x, cursor.y],
                pointer_place,
                under_pointer: ext.gnome_windows.windows_at_pointer(cursor, ...pointer_place),
                has_tree: this.gnome_forest.forest.find_tree(pointer_place) !== null,
                on_different_monitor,
            },
            ext.settings.get_stacking_with_mouse(),
        );
    }

    move(window: ShatterWindow, target: ShatterWindow, move_by: MoveBy) {
        const win = GShatterWindow.of(window);
        this.gnome_forest.detach_window(win);
        this.gnome_forest.attach_to_window(GShatterWindow.of(target), win, move_by);
    }

    create_stack(target: ShatterWindow) {
        this.gnome_forest.create_stack(GShatterWindow.of(target));
    }

    leave_stack(window: ShatterWindow, direction: Direction) {
        const win = GShatterWindow.of(window);
        if (win.stack) this.ext.gnome_tiling_mode.move_from_stack(win.stack, win, direction, true);
    }

    beside_stack(window: ShatterWindow, target: ShatterWindow, direction: Direction) {
        const stack = GShatterWindow.of(target).stack;
        if (!stack) return;

        const win = GShatterWindow.of(window);
        win.ignore_detach = true;
        this.gnome_forest.detach_window(win);
        this.ext.gnome_tiling_mode.move_alongside_stack(stack, win, direction);
    }

    into_tree(window: ShatterWindow, place: MonitorWorkspaceID) {
        const win = GShatterWindow.of(window);
        this.gnome_forest.detach_window(win);
        const largest = this.gnome_forest.largest_on_workspace(...place);
        if (largest) {
            this.gnome_forest.attach_to_window(largest, win, { auto: 0 });
        } else {
            this.gnome_forest.attach_to_monitor(win, place, this.ext.settings.get_smart_gaps());
        }
    }
}
