import type Mtk from 'gi://Mtk';

import type { MoveBy } from '../core/forest.js';
import type { Direction } from '../core/placement.js';
import type { ShatterWindow } from '../core/shatter_window.js';
import type { Ext } from '../extension.js';
import type { GnomeForest } from './gnome_forest.js';

import { Drop, type DropPort } from '../core/drop.js';
import { GShatterWindow } from './g_shatter_window.js';

export class GnomeDrop implements DropPort {
    private readonly drop = new Drop(this);

    constructor(
        private readonly ext: Ext,
        private readonly gnome_forest: GnomeForest,
    ) {}

    onto(win: GShatterWindow, target: GShatterWindow, cursor: Mtk.Rectangle) {
        const { ext } = this;
        this.drop.onto(
            ext.gnome_layout.layout(),
            win,
            target,
            [cursor.x, cursor.y],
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
        const stack = this.gnome_forest.find_stack(win);
        if (stack) this.ext.gnome_tiling_mode.move_from_stack(stack, win, direction, true);
    }

    beside_stack(window: ShatterWindow, target: ShatterWindow, direction: Direction) {
        const stack = this.gnome_forest.find_stack(GShatterWindow.of(target));
        if (stack) this.ext.gnome_tiling_mode.move_alongside_stack(stack, GShatterWindow.of(window), direction);
    }
}
