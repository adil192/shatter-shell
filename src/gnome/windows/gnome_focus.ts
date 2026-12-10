import type { Leaf } from '../../core/tree/leaf.js';
import type { ShatterWindow } from '../../core/windows/shatter_window.js';
import type { Ext } from '../../extension.js';

import { FocusSelector } from './focus_selector.js';
import { GShatterWindow } from './g_shatter_window.js';

/** Moves the focus between windows, and between the tabs of a stack, by keyboard */
export class GnomeFocus {
    /** Performs focus selections */
    focus_selector: FocusSelector = new FocusSelector();

    constructor(private readonly ext: Ext) {}

    focus_left() {
        this.stack_select(
            (id, stack) => (id === 0 ? null : stack.windows[id - 1]),
            () => this.focus_selector.left(this.ext, null)?.request_activate(),
        );
    }

    focus_right() {
        this.stack_select(
            (id, stack) => stack.windows[id + 1],
            () => this.focus_selector.right(this.ext, null)?.request_activate(),
        );
    }

    focus_down() {
        this.focus_selector.down(this.ext, null)?.request_activate();
    }

    focus_up() {
        this.focus_selector.up(this.ext, null)?.request_activate();
    }

    stack_select(select: (id: number, stack: Leaf) => ShatterWindow | null | undefined, focus_shift: () => void) {
        const switched = this.stack_switch(stack => {
            if (stack.tabbed) {
                const id = stack.find(stack.active.id);
                if (id !== null) {
                    const next = select(id, stack);
                    if (next !== null && next !== undefined) {
                        stack.activate(next.id);
                        GShatterWindow.of(next).request_activate();
                        return true;
                    }
                }
            }

            return false;
        });

        if (!switched) {
            focus_shift();
        }
    }

    stack_switch(apply: (stack: Leaf) => boolean): boolean {
        if (!this.ext.gnome_forest) return false;

        const window = this.ext.gnome_windows.get_focused_window();
        if (!window) return false;

        const node = this.ext.gnome_forest.find_stack(window);
        return node ? apply(node[1]) : false;
    }
}
