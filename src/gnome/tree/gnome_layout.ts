import type Mtk from 'gi://Mtk';

import Meta from 'gi://Meta';

import type { Movement } from '../../core/movement.js';
import type { Forest } from '../../core/tree/forest.js';
import type { Fork } from '../../core/tree/fork.js';
import type { Ext } from '../../extension.js';
import type { GShatterWindow } from '../g_shatter_window.js';

import { NodeKind } from '../../core/tree/node.js';
import { Placements } from '../../core/tree/placements.js';
import { resize } from '../../core/tree/resize.js';
import { Log } from '../../log.js';
import { TAB_HEIGHT_UNSCALED } from '../../stack.js';

export class GnomeLayout {
    /** What was measured since the last arrange. */
    private readonly placements: Placements;

    constructor(private readonly ext: Ext) {
        this.placements = new Placements({
            get gap_inner() {
                return ext.sizes.gap_inner;
            },
            get gap_inner_half() {
                return ext.sizes.gap_inner_half;
            },
            tab_height: () => ext.sizes.scale * TAB_HEIGHT_UNSCALED,
            manually_moved: () => ext.grab.window !== null || ext.gnome_tiling_mode.resizing_window,
        });
    }

    measure(fork: Fork, area: Mtk.Rectangle) {
        fork.measure(this.placements, area);
    }

    /** Measures and arranges windows in the tree from the given fork to the specified area. */
    tile(fork: Fork, area: Mtk.Rectangle) {
        this.measure(fork, area);
        this.arrange();
    }

    /** Resize a window from a given fork based on a supplied movement. */
    resize(fork: Fork, window: WindowId, movement: Movement, rect: Mtk.Rectangle) {
        resize(this.placements, fork, window, movement, rect);
    }

    /** Place all windows into their calculated positions. */
    arrange() {
        const { ext, placements } = this;
        for (const [window_id, rect] of placements.windows) {
            const window = ext.windows.get(window_id);
            if (!window) continue;

            let on_complete = () => {
                if (!window.actor_exists()) return;
            };

            if (ext.gnome_tiling_mode.window !== null) {
                if (ext.gnome_tiling_mode.window === window_id) {
                    on_complete = () => {
                        ext.set_overlay(window.frame());

                        if (!window.actor_exists()) return;
                    };
                }
            }

            this.move(window, rect, on_complete);
        }

        placements.windows.clear();

        for (const stack of placements.leaves.splice(0)) {
            ext.gnome_forest?.update_stack(stack);
        }
    }

    migrate(forest: Forest, fork: Fork, area: Mtk.Rectangle, monitor: MonitorID, workspace: WorkspaceID) {
        const { ext } = this;
        if (ext.gnome_forest && fork.is_root) {
            const primary = global.display.get_primary_monitor() === monitor;

            fork.monitor = monitor;
            fork.workspace = workspace;
            fork.on_primary_display = primary;

            const blocked = [];

            for (const child of forest.iter(fork)) {
                switch (child.inner.kind) {
                    case NodeKind.FORK:
                        // Its monitor and workspace are the tree's, which have already changed
                        break;
                    case NodeKind.LEAF:
                        for (const { id } of child.inner.windows) {
                            const window = ext.windows.get(id);
                            if (!window) continue;
                            ext.size_signals_block(window);
                            window.meta.change_workspace_by_index(workspace, true);
                            blocked.push(window);
                        }
                }
            }

            area.x += ext.sizes.gap_outer;
            area.y += ext.sizes.gap_outer;
            area.width -= ext.sizes.gap_outer * 2;
            area.height -= ext.sizes.gap_outer * 2;

            fork.set_area(area.copy());
            this.tile(fork, area);

            for (const window of blocked) {
                ext.size_signals_unblock(window);
            }
        }
    }

    private move(window: GShatterWindow, rect: Mtk.Rectangle, on_complete: () => void) {
        const { ext } = this;
        if (!(window.meta instanceof Meta.Window)) {
            Log.error(`attempting to move a window in a tree which lacks a Meta.Window`);
            return;
        }

        const actor = window.meta.get_compositor_private<Meta.WindowActor | null>();

        if (!actor) {
            Log.warn(`Window(${window.id}) does not have an actor, and therefore cannot be moved`);
            return;
        }

        ext.size_signals_block(window);
        window.move(rect, () => {
            on_complete();
            ext.size_signals_unblock(window);
        });
    }
}
