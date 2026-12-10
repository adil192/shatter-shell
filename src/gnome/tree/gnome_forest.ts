import Mtk from 'gi://Mtk';

import type { Forest, ForestJson } from '../../core/tree/forest.js';
import type { Fork } from '../../core/tree/fork.js';
import type { Leaf } from '../../core/tree/leaf.js';
import type { MoveBy } from '../../core/tree/placement.js';
import type { Tiler } from '../../core/windows/tiler.js';
import type { Ext } from '../../ext.js';

import { workspaceID, type MonitorID, type WorkspaceID, type MonitorWorkspaceID } from '../../core/common/ids.js';
import { Result, Ok, Err } from '../../core/common/result.js';
import * as gaps from '../../core/tree/smart_gaps.js';
import { Log } from '../common/log.js';
import { GShatterWindow } from '../windows/g_shatter_window.js';
import { GnomeTabBar } from './gnome_tab_bar.js';

export type GnomeForestJson = {
    forest: ForestJson;
};

/** The GNOME side of the Forest: tiles windows into its trees and lays them out, while auto-tiling is on */
export class GnomeForest {
    forest: Forest;

    private readonly make_tab_bar = (leaf: Leaf) => new GnomeTabBar(this.ext, leaf);

    private readonly tiler: Tiler = {
        tile: id => {
            const window = this.ext.gnome_windows.windows.get(id);
            if (window) this.auto_tile(window, false);
        },
        untile: id => {
            const window = this.ext.gnome_windows.windows.get(id);
            if (window?.leaf?.parent) this.detach_window(window);
        },
    };

    constructor(
        private readonly ext: Ext,
        forest: Forest,
    ) {
        this.forest = forest;
    }

    toJson(): GnomeForestJson {
        return {
            forest: this.forest.toJson(),
        };
    }

    /** Puts back saved trees; fills `revived` with each revived fork by the id it was saved with */
    revive(json: GnomeForestJson, revived: Map<number, Fork>) {
        const { ext } = this;
        this.forest.revive(
            json.forest,
            leaf => new GnomeTabBar(ext, leaf),
            id => ext.gnome_windows.windows.get(id) ?? null,
            monitor => global.display.get_primary_monitor() === monitor,
            revived,
        );
    }

    /** Swap window associations in the auto-tiler
     *
     * Call this when a window has swapped positions with another, so that we
     * may update the associations in the auto-tiler world.
     */
    attach_swap(a_win: GShatterWindow, b_win: GShatterWindow) {
        const a_fork = a_win.leaf?.parent ?? null,
            b_fork = b_win.leaf?.parent ?? null;

        if (!a_fork || !b_fork) return;

        if (a_win.stack !== null) a_win = GShatterWindow.of(a_win.stack.active);
        if (b_win.stack !== null) b_win = GShatterWindow.of(b_win.stack.active);

        const a_fn = a_fork.replace_window(a_win, b_win);

        const b_fn = b_fork.replace_window(b_win, a_win);

        if (a_fn) a_fn();
        if (b_fn) b_fn();

        a_win.visibility.show_now();
        b_win.visibility.show_now();

        this.tile(a_fork, a_fork.area);
        this.tile(b_fork, b_fork.area);
    }

    update_tree(fork: Fork, monitor: MonitorID, smart_gaps: boolean) {
        gaps.refit(fork, smart_gaps, this.ext.sizes, this.ext.gnome_monitors.monitor_work_area(monitor));

        const lone = fork.left.is_leaf() && !fork.left.tabbed ? fork.left.active : null;
        if (lone) GShatterWindow.of(lone).smart_gapped = fork.smart_gapped;

        this.tile(fork, fork.area);
    }

    /** Attaches `win` to an optionally-given monitor */
    attach_to_monitor(win: GShatterWindow, workspace_id: MonitorWorkspaceID, smart_gaps: boolean) {
        const work_area = this.ext.gnome_monitors.monitor_work_area(workspace_id[0]);
        const rect = gaps.area(smart_gaps, this.ext.sizes, work_area);

        const on_primary = global.display.get_primary_monitor() === workspace_id[0];
        const fork = this.forest.add_tree(win, rect.copy(), workspace_id, on_primary).root;
        this.ext.gnome_windows.remember_place(win.id);
        fork.smart_gapped = smart_gaps;
        win.smart_gapped = smart_gaps;

        this.tile(fork, rect);
    }

    /** Tiles a window into another */
    attach_to_window(
        attachee: GShatterWindow,
        attacher: GShatterWindow,
        move_by: MoveBy,
        stack_from_left: boolean = true,
    ): boolean {
        const attached = this.forest.attach_window(attachee, attacher, move_by, stack_from_left);

        if (attached) {
            this.ext.gnome_windows.remember_place(attacher.id);
            const fork = attached;
            gaps.after_join(fork, this.ext.sizes, this.ext.gnome_monitors.monitor_work_area(fork.monitor));

            this.tile(fork, fork.area.copy());
            return true;
        }

        return false;
    }

    /** Tile a window onto a workspace */
    attach_to_workspace(win: GShatterWindow, id: MonitorWorkspaceID) {
        if (this.ext.gnome_monitors.should_ignore_workspace(id[0])) {
            id = [id[0], workspaceID(0)];
        }

        const tree = this.forest.find_tree(id);

        if (tree) {
            const onto = this.largest_window_on(tree.root);
            if (onto) {
                if (this.attach_to_window(onto, win, { auto: 0 })) {
                    return;
                }
            }
        }

        this.attach_to_monitor(win, id, this.ext.settings.get_smart_gaps());
    }

    /** Automatically tiles a window into the window tree.
     *
     * ## Implementation Notes
     *
     * - First tries to tile onto the focused window
     * - Then tries to tile onto a monitor
     */
    auto_tile(win: GShatterWindow, ignore_focus: boolean = false) {
        const result = this.fetch_mode(win, ignore_focus);
        this.detach_window(win);
        if (!result.ok) {
            Log.debug(`attach to workspace: ${result.why}`);
            this.attach_to_workspace(win, this.ext.gnome_windows.workspace_id(win));
        } else {
            Log.debug(`attaching to window ${win.id}`);
            this.attach_to_window(result.value, win, { auto: 0 });
        }
    }

    /** Destroy all widgets owned by this object. Call before dropping. */
    destroy() {
        for (const { root: fork } of this.forest.trees) {
            for (const node of this.forest.iter(fork)) {
                if (node.is_leaf()) {
                    for (const window of node.windows) {
                        this.ext.gnome_windows.restore_place(window.id);
                    }
                }
            }
        }

        for (const fork of this.forest.forks()) fork.destroy();

        this.ext.gnome_windows.show_border_on_focused();
    }

    /**
     * Detaches the window from a tiling branch, if it is attached to one.
     * `dissolve_stack` is false when the window will return to its stack.
     */
    detach_window(win: GShatterWindow, dissolve_stack: boolean = true) {
        const stack = dissolve_stack ? this.find_stack(win)?.[1] : null;

        const prev_fork = win.leaf?.parent ?? null;
        if (prev_fork) {
            const reflow_fork = this.forest.detach(prev_fork, win.id);
            this.ext.gnome_windows.restore_place(win.id);

            if (reflow_fork) {
                const fork = reflow_fork;
                gaps.after_leave(
                    fork,
                    this.ext.settings.get_smart_gaps(),
                    this.ext.gnome_monitors.monitor_work_area(fork.monitor),
                );

                this.tile(fork, fork.area);
            }

            win.ignore_detach = false;
        }

        if (stack) this.dissolve_single_stack(stack);
    }

    /** Turns a stack back into a plain window once only one window is left in it. */
    dissolve_single_stack(stack: Leaf) {
        if (!this.ext.settings.get_dissolve_single_window_stacks()) return;
        if (stack.windows.length !== 1) return;

        const window = GShatterWindow.of(stack.windows[0]!);
        const fork = this.get_parent_fork(window);
        if (fork) this.unstack(fork, window);
    }

    find_stack(win: GShatterWindow): [Fork, Leaf, boolean] | null {
        const leaf = win.leaf;
        const fork = leaf?.tabbed ? leaf.parent : null;
        if (fork) {
            const branch = fork.left === leaf ? fork.left : fork.right;
            if (branch?.is_leaf()) return [fork, branch, branch === fork.left];
        }

        return null;
    }

    /** Find the fork that belongs to a window */
    get_parent_fork(window: GShatterWindow): Fork | null {
        return window.leaf?.parent ?? null;
    }

    /** Finds the largest tilable window in the tree under `fork` */
    private largest_window_on(fork: Fork): GShatterWindow | null {
        let largest_window = null;
        let largest_size = 0;

        const window_compare = (window: GShatterWindow) => {
            if (window.is_tilable()) {
                const rect = window.frame();
                const size = rect.width * rect.height;
                if (size > largest_size) {
                    largest_size = size;
                    largest_window = window;
                }
            }
        };

        for (const node of this.forest.iter(fork)) {
            if (!node.is_leaf()) continue;
            window_compare(GShatterWindow.of(node.windows[0]!));
        }

        return largest_window;
    }

    largest_on_workspace(monitor: MonitorID, workspace: WorkspaceID): GShatterWindow | null {
        const workspace_id: MonitorWorkspaceID = [monitor, workspace];
        const tree = this.forest.find_tree(workspace_id);
        if (tree) {
            return this.largest_window_on(tree.root);
        }

        return null;
    }

    /** Schedules a fork to be reflowed */
    reflow(win: GShatterWindow) {
        if (!win.leaf) return;

        // The window may change forks, or auto-tiling may stop, before the main loop gets to it
        this.ext.gnome_events.register_fn(() => {
            if (this.ext.gnome_forest !== this) return;
            const fork = win.leaf?.parent ?? null;
            if (fork && !fork.detached) this.tile(fork, fork.area);
        });
    }

    /** Lays out the tree from the given fork in the given area */
    tile(fork: Fork, area: Mtk.Rectangle) {
        fork.lay_out(this.ext.gnome_layout.layout(), area);
    }

    toggle_floating() {
        const focused = this.ext.gnome_windows.get_focused_window();
        if (!focused) return;

        focused.toggle_floating(focused.was_tilable, this.tiler);
        focused.reconsider_tiling();

        this.ext.gnome_events.register_fn(() => focused.request_activate(true));
    }

    toggle_orientation(window: GShatterWindow) {
        const result = this.toggle_orientation_(window);
        if (!result.ok) {
            Log.warn(`toggle_orientation: ${result.why}`);
        }
    }

    toggle_stacking(window?: GShatterWindow) {
        const focused = window ?? this.ext.gnome_windows.get_focused_window();
        if (!focused) return;

        // Disable floating if floating is enabled
        if (focused.floating) {
            focused.floating = false;
            this.auto_tile(focused, false);
        }

        const fork = focused.leaf?.parent ?? null;
        if (fork) {
            this.unstack(fork, focused, true);
        }
    }

    unstack(fork: Fork, win: GShatterWindow, toggled: boolean = false) {
        if (win.leaf?.unstack(toggled, this.make_tab_bar)) this.tile(fork, fork.area);
        this.tile(fork, fork.area);
    }

    create_stack(window: GShatterWindow) {
        const leaf = window.leaf;
        const fork = leaf?.parent ?? null;
        if (!leaf || !fork || leaf.tabbed) return;

        leaf.create_tab_bar(this.make_tab_bar);
        this.tile(fork, fork.area);
    }

    windows_are_siblings(a: GShatterWindow, b: GShatterWindow): Fork | null {
        const a_parent = a.leaf?.parent ?? null;
        const b_parent = b.leaf?.parent ?? null;

        if (a_parent !== null && a_parent === b_parent) {
            return a_parent;
        }

        return null;
    }

    private fetch_mode(win: GShatterWindow, ignore_focus: boolean = false): Result<GShatterWindow, string> {
        if (ignore_focus) {
            return Err('ignoring focus');
        }

        const prev = this.ext.focus_history.previous_to(win.id);

        if (prev === null) {
            return Err('no window has been previously focused');
        }

        const onto = this.ext.gnome_windows.windows.get(prev);

        if (!onto) {
            return Err('no focus window');
        }

        if (onto.id === win.id) {
            return Err('tiled window and attach window are the same window');
        }

        if (!onto.is_tilable()) {
            return Err('focused window is not tilable');
        }

        if (onto.meta.minimized) {
            return Err('previous window was minimized');
        }

        if (onto.leaf === null) {
            return Err('focused window is not attached');
        }

        return onto.monitor_id() == win.monitor_id() && onto.workspace_id() == win.workspace_id()
            ? Ok(onto)
            : Err('window is not on the same monitor or workspace');
    }

    private toggle_orientation_(focused: GShatterWindow): Result<void, string> {
        if (focused.is_maximized()) {
            return Err('cannot toggle maximized window');
        }

        const fork = focused.leaf?.parent ?? null;
        if (!fork) {
            return Err(`window is not attached to the tree`);
        }

        if (!fork.right) return Ok(void 0);

        fork.toggle_orientation();
        this.tile(fork, fork.area);

        for (const child of this.forest.iter(fork)) {
            if (child.is_leaf()) continue;

            child.rebalance_orientation();
            this.tile(child, child.area);
        }

        return Ok(void 0);
    }
}
