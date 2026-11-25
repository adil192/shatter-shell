import Mtk from 'gi://Mtk';

import type { Forest, ForestJson, MoveBy, MoveByCursor } from '../core/forest.js';
import type { Fork } from '../core/fork.js';
import type { Ext } from '../extension.js';
import type { GShatterWindow } from './g_shatter_window.js';

import { Arena } from '../core/arena.js';
import * as geom from '../core/geom.js';
import * as node from '../core/node.js';
import { Orientation } from '../core/orientation.js';
import * as lib from '../lib.js';
import { Result, Ok, Err } from '../result.js';
import { Stack, type StackJson } from '../stack.js';
import * as tiling from './gnome_tiling_mode.js';

const { NodeKind } = node;
import { Log } from '../log.js';

export type GnomeForestJson = {
    forest: ForestJson;
    stacks: Array<StackJson | null>;
};

/** The GNOME side of the Forest: tiles windows into its trees and lays them out, while auto-tiling is on */
export class GnomeForest {
    forest: Forest<Stack>;

    constructor(
        private readonly ext: Ext,
        forest: Forest<Stack>,
    ) {
        this.forest = forest;
    }

    toJson(): GnomeForestJson {
        return {
            forest: this.forest.toJson(),
            stacks: this.forest.stacks.toJson(stack => stack.toJson()),
        };
    }

    /** Revives into `forest`, a new, empty one; fills `revived` with each revived fork by the id it was saved with */
    static fromJson(ext: Ext, json: GnomeForestJson, forest: Forest<Stack>, revived: Map<number, Fork>): GnomeForest {
        const tabbed = forest.revive(json.forest, id => ext.windows.get(id) ?? null, revived);

        // Each stack keeps its slot, which minimized windows remember it by
        const slots = json.stacks.map((saved, idx) => {
            const leaf = tabbed.get(idx);
            return saved && leaf ? { saved, leaf } : null;
        });
        forest.stacks = Arena.fromJson(slots, ({ saved, leaf }) => Stack.fromJson(ext, saved, leaf));
        return new GnomeForest(ext, forest);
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

        if (a_win.stack !== null) {
            const stack = this.forest.stacks.get(a_win.stack);
            if (stack) {
                const active = this.ext.windows.get(stack.active);
                if (!active) return;

                a_win = active;
            }
        }

        if (b_win.stack !== null) {
            const stack = this.forest.stacks.get(b_win.stack);
            if (stack) {
                const active = this.ext.windows.get(stack.active);
                if (!active) return;

                b_win = active;
            }
        }

        const a_fn = a_fork.replace_window(this, a_win, b_win);

        const b_fn = b_fork.replace_window(this, b_win, a_win);

        if (a_fn) a_fn();
        if (b_fn) b_fn();

        a_win.visibility.show_now();
        b_win.visibility.show_now();

        this.tile(a_fork, a_fork.area);
        this.tile(b_fork, b_fork.area);
    }

    update_tree(fork: Fork, monitor: MonitorID, smart_gaps: boolean) {
        const rect = this.ext.monitor_work_area(monitor);

        fork.smart_gapped = smart_gaps && fork.right === null;

        if (!fork.smart_gapped) {
            rect.x += this.ext.sizes.gap_outer;
            rect.y += this.ext.sizes.gap_outer;
            rect.width -= this.ext.sizes.gap_outer * 2;
            rect.height -= this.ext.sizes.gap_outer * 2;
        }

        const lone = fork.left.lone_window();
        const lone_window = lone ? this.ext.windows.get(lone.id) : undefined;
        if (lone_window) lone_window.smart_gapped = fork.smart_gapped;

        fork.area = fork.set_area(rect.copy());
        fork.length_left = Math.round(fork.prev_ratio * fork.length());
        this.tile(fork, fork.area);
    }

    /** Attaches `win` to an optionally-given monitor */
    attach_to_monitor(win: GShatterWindow, workspace_id: MonitorWorkspaceID, smart_gaps: boolean) {
        const rect = this.ext.monitor_work_area(workspace_id[0]);

        if (!smart_gaps) {
            rect.x += this.ext.sizes.gap_outer;
            rect.y += this.ext.sizes.gap_outer;
            rect.width -= this.ext.sizes.gap_outer * 2;
            rect.height -= this.ext.sizes.gap_outer * 2;
        }

        const on_primary = global.display.get_primary_monitor() === workspace_id[0];
        const fork = this.forest.add_tree(win, rect.copy(), workspace_id, on_primary).root;
        this.ext.remember_place(win.id);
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
        const attached = this.forest.attach_window(this, attachee, attacher, move_by, stack_from_left);

        if (attached) {
            this.ext.remember_place(attacher.id);
            const fork = attached;
            if (fork.is_root && fork.smart_gapped && fork.right) {
                fork.smart_gapped = false;
                const rect = this.ext.monitor_work_area(fork.monitor);

                rect.x += this.ext.sizes.gap_outer;
                rect.y += this.ext.sizes.gap_outer;
                rect.width -= this.ext.sizes.gap_outer * 2;
                rect.height -= this.ext.sizes.gap_outer * 2;

                fork.set_area(rect);
            }

            this.tile(fork, fork.area.copy());
            return true;
        }

        return false;
    }

    /** Tile a window onto a workspace */
    attach_to_workspace(win: GShatterWindow, id: MonitorWorkspaceID) {
        if (this.ext.should_ignore_workspace(id[0])) {
            id = [id[0], 0];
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
            this.attach_to_workspace(win, this.ext.workspace_id(win));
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
                    for (const window of node.inner.windows) {
                        this.ext.restore_place(window.id);
                    }
                }
            }
        }

        for (const stack of this.forest.stacks.values()) stack.destroy();
        for (const fork of this.forest.forks.values()) fork.leave();

        this.forest.stacks.truncate(0);
        this.ext.show_border_on_focused();
    }

    /** Detaches the window from a tiling branch, if it is attached to one. */
    detach_window(win: GShatterWindow) {
        const stack = this.find_stack(win)?.[1].inner;

        const prev_fork = win.leaf?.parent ?? null;
        if (prev_fork) {
            const reflow_fork = this.forest.detach(this, prev_fork, win.id);
            this.ext.restore_place(win.id);

            if (reflow_fork) {
                const fork = reflow_fork;
                if (fork.is_root && this.ext.settings.get_smart_gaps() && fork.right === null) {
                    const rect = this.ext.monitor_work_area(fork.monitor);
                    fork.set_area(rect);
                    fork.smart_gapped = true;
                }

                this.tile(fork, fork.area);
            }

            win.ignore_detach = false;
        }

        if (stack?.kind === NodeKind.LEAF) this.dissolve_single_stack(stack);
    }

    /** Turns a stack back into a plain window once only one window is left in it. */
    dissolve_single_stack(stack: node.NodeLeaf) {
        if (!this.ext.settings.get_dissolve_single_window_stacks()) return;
        if (stack.windows.length !== 1) return;

        const window = this.ext.windows.get(stack.windows[0]!.id);
        const fork = window ? this.get_parent_fork(window) : null;
        if (window && fork) this.unstack(fork, window);
    }

    /** Swaps the location of two windows if the dropped window was dropped onto its sibling */
    dropped_on_sibling(win: GShatterWindow, swap: boolean = true): boolean {
        const fork = win.leaf?.parent ?? null;

        if (fork) {
            const cursor = lib.cursor_rect();
            const left = fork.left.lone_window();
            const right = fork.right?.lone_window() ?? null;

            if (left && right && fork.right) {
                const sibling = left.id === win.id ? right : left;
                if (left.id === win.id || right.id === win.id) {
                    if (this.ext.windows.get(sibling.id)?.frame().contains_rect(cursor)) {
                        if (swap) {
                            const temp = fork.left;
                            fork.left = fork.right;
                            fork.right = temp;

                            this.tile(fork, fork.area);
                        }

                        return true;
                    }
                }
            }
        }

        return false;
    }

    find_stack(win: GShatterWindow): [Fork, node.Node<node.NodeLeaf>, boolean] | null {
        const fork = win.leaf?.parent ?? null;
        if (fork) {
            if (fork.left.is_in_stack(win.id)) {
                return [fork, fork.left, true];
            } else if (fork.right && fork.right.is_in_stack(win.id)) {
                return [fork, fork.right, false];
            }
        }

        return null;
    }

    /** Find the fork that belongs to a window */
    get_parent_fork(window: GShatterWindow): Fork | null {
        return window.leaf?.parent ?? null;
    }

    /** Finds the largest tilable window on a monitor + workspace. */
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
            const window = this.ext.windows.get(node.inner.windows[0]!.id);
            if (window) window_compare(window);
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

    /** Performed when a window that has been dropped is destined to be tiled
     *
     * ## Implementation Notes
     *
     * - If the window is dropped onto a window, tile onto it
     * - If no window is present, tile onto the monitor
     */
    on_drop(win: GShatterWindow, via_overview: boolean = false) {
        const [cursor, monitor] = this.ext.cursor_status();
        const workspace = this.ext.active_workspace();

        if (win.frame().contains_rect(cursor)) {
            via_overview = false;
        }

        const attach_mon = () => {
            const attach_to = this.largest_on_workspace(monitor, workspace);
            if (attach_to) {
                this.attach_to_window(attach_to, win, { auto: 0 });
            } else {
                this.attach_to_monitor(win, [monitor, workspace], this.ext.settings.get_smart_gaps());
            }
        };

        if (via_overview) {
            this.detach_window(win);
            attach_mon();
            return;
        }

        let attach_to = null;
        for (const found of this.ext.windows_at_pointer(cursor, monitor, workspace)) {
            if (found != win && found.leaf !== null) {
                attach_to = found;
                break;
            }
        }

        const fork = this.get_parent_fork(win);
        if (!fork) return;

        const windowless = this.largest_on_workspace(monitor, workspace) === null;

        // If it appears to not be attaching to anything, assume we are attaching to its sibling
        if (attach_to === null) {
            const left = fork.left.lone_window();
            const right = fork.right?.lone_window() ?? null;
            if (left && right) {
                attach_to = this.ext.windows.get((left.id === win.id ? right : left).id) ?? null;
            } else if (!windowless) {
                this.tile(fork, fork.area);
            }
        }

        if (windowless) {
            this.detach_window(win);
            this.attach_to_monitor(win, [monitor, workspace], this.ext.settings.get_smart_gaps());
        } else if (attach_to) {
            this.place_or_stack(win, attach_to, cursor);
        } else {
            this.detach_window(win);
            attach_mon();
        }
    }

    place_or_stack(win: GShatterWindow, attach_to: GShatterWindow, cursor: Mtk.Rectangle): boolean {
        const fork = this.get_parent_fork(attach_to);
        if (!fork) return true;

        const is_sibling = this.windows_are_siblings(win, attach_to);

        const attach_area: Mtk.Rectangle =
            (win.stack === null && attach_to.stack === null && is_sibling) || (win.stack === null && is_sibling)
                ? fork.area
                : attach_to.meta.get_frame_rect();

        let placement: MoveBy | null = cursor_placement(this.ext, attach_area, cursor);
        const stack = this.find_stack(attach_to);

        const matching_stack = win.stack !== null && win.stack === attach_to.stack;
        const { Left, Up, Right, Down } = tiling.Direction;

        const swap = (o: Orientation, d: tiling.Direction) => {
            fork.set_orientation(o);
            const is_left = fork.left.is_window(win.id);
            const swap = (is_left && (d == Right || d == Down)) || (!is_left && (d == Left || d == Up));

            if (swap) {
                fork.swap_branches();
            }

            this.tile(fork, fork.area);
        };

        if (placement) {
            const direction =
                placement.orientation === Orientation.HORIZONTAL
                    ? placement.swap
                        ? Left
                        : Right
                    : placement.swap
                      ? Up
                      : Down;

            if (stack) {
                if (matching_stack) {
                    this.ext.gnome_tiling_mode.move_from_stack(stack, win, direction, true);
                    return true;
                } else if (attach_to.stack !== null) {
                    const onto_stack = this.find_stack(attach_to);
                    if (onto_stack) {
                        if (is_sibling && win.stack === null) {
                            swap(placement.orientation, direction);
                            return true;
                        } else {
                            this.ext.gnome_tiling_mode.move_alongside_stack(onto_stack, win, direction);
                        }

                        return true;
                    }
                }
            } else if (is_sibling && win.stack === null) {
                swap(placement.orientation, direction);
                return true;
            } else if (fork.is_root && fork.right === null) {
                this.detach_window(win);
                this.attach_to_window(attach_to, win, placement);
                swap(placement.orientation, direction);
                return true;
            }
        } else if (matching_stack) {
            this.tile(fork, fork.area);
            return true;
        } else {
            if (attach_to.stack === null) this.create_stack(attach_to);

            placement = { auto: 0 };
        }

        this.detach_window(win);
        return this.attach_to_window(attach_to, win, placement);
    }

    /** Schedules a fork to be reflowed */
    reflow(win: GShatterWindow) {
        const fork = win.leaf?.parent ?? null;
        if (!fork) return;

        this.ext.register_fn(() => {
            if (!fork.detached) this.tile(fork, fork.area);
        });
    }

    tile(fork: Fork, area: Mtk.Rectangle) {
        this.ext.gnome_layout.tile(this.forest, fork, area);
    }

    toggle_floating() {
        const focused = this.ext.get_focused_window();
        if (!focused) return;

        if (focused.was_tilable) {
            focused.force_tile = false;
            if (focused.leaf?.parent) {
                this.detach_window(focused);
            }
            focused.floating = true;
        } else {
            focused.floating = false;
            focused.force_tile = true;
            this.auto_tile(focused, false);
        }
        focused.reconsider_tiling();

        this.ext.register_fn(() => focused.request_activate(true));
    }

    toggle_orientation(window: GShatterWindow) {
        const result = this.toggle_orientation_(window);
        if (!result.ok) {
            Log.warn(`toggle_orientation: ${result.why}`);
        }
    }

    toggle_stacking(window?: GShatterWindow) {
        const focused = window ?? this.ext.get_focused_window();
        if (!focused) return;

        // Disable floating if floating is enabled
        if (focused.floating) {
            focused.floating = false;
            this.auto_tile(focused, false);
        }

        const fork = focused.leaf?.parent ?? null;
        if (fork) this.unstack(fork, focused, true);
    }

    unstack(fork: Fork, win: GShatterWindow, toggled: boolean = false) {
        if (toggled && fork.left.is_window(win.id)) {
            this.add_tabs(fork.left);
            this.ext.gnome_layout.measure(this.forest, fork, fork.area);
        } else if (fork.left.is_in_stack(win.id)) {
            if (fork.left.inner.windows.length === 1) {
                this.remove_tabs(fork.left);
                this.ext.gnome_layout.measure(this.forest, fork, fork.area);
                if (!fork.right) this.forest.reassign_to_parent(fork, fork.left);
            }
        } else if (toggled && fork.right && fork.right.is_window(win.id)) {
            this.add_tabs(fork.right);
            this.ext.gnome_layout.measure(this.forest, fork, fork.area);
        } else if (fork.right && fork.right.is_in_stack(win.id)) {
            if (fork.right.inner.windows.length === 1) {
                this.remove_tabs(fork.right);
                this.ext.gnome_layout.measure(this.forest, fork, fork.area);
            }
        }

        this.tile(fork, fork.area);
    }

    private add_tabs(leaf: node.Node<node.NodeLeaf>) {
        if (leaf.inner.tabbed) return;

        leaf.inner.tabbed = true;
        leaf.inner.idx = this.forest.stacks.insert(new Stack(this.ext, leaf.inner));
    }

    private remove_tabs(leaf: node.Node<node.NodeLeaf>) {
        if (leaf.inner.idx !== null) this.forest.stacks.remove(leaf.inner.idx)?.destroy();

        leaf.inner.tabbed = false;
        leaf.inner.idx = null;
    }

    create_stack(window: GShatterWindow) {
        const fork = window.leaf?.parent ?? null;
        if (!fork) return;

        const leaf = fork.left.is_window(window.id) ? fork.left : fork.right?.is_window(window.id) ? fork.right : null;
        if (!leaf) return;

        this.add_tabs(leaf);
        this.ext.gnome_layout.measure(this.forest, fork, fork.area);
    }

    update_stack(stack: node.NodeLeaf) {
        const container = this.forest.view_of(stack);
        if (!container) return;

        container.sync();
        if (stack.rect) container.update_positions(stack.rect);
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

        const onto = this.ext.windows.get(prev);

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
        this.ext.gnome_layout.measure(this.forest, fork, fork.area);

        for (const child of this.forest.iter(fork)) {
            if (child.inner.kind != NodeKind.FORK) continue;

            const child_fork = child.inner.fork;
            if (!child_fork.detached) {
                child_fork.rebalance_orientation();
                this.ext.gnome_layout.measure(this.forest, child_fork, child_fork.area);
            } else {
                Log.error(`toggle_orientation: Fork(${child_fork.id}) does not exist to have its orientation toggled`);
            }
        }

        this.ext.gnome_layout.arrange(this.forest);

        return Ok(void 0);
    }
}

/** Enables deriving the orientation that a window will be attached by the mouse position.
 *
 * A null indicates that the window should be stacked
 */
export function cursor_placement(ext: Ext, area: Mtk.Rectangle, cursor: Mtk.Rectangle): MoveByCursor | null {
    const { LEFT, RIGHT, TOP, BOTTOM } = geom.Side;
    const { HORIZONTAL, VERTICAL } = Orientation;

    const { side } = geom.nearest_side([cursor.x, cursor.y], area, ext.settings.get_stacking_with_mouse());

    const res: [Orientation, boolean] | null =
        side === LEFT
            ? [HORIZONTAL, true]
            : side === RIGHT
              ? [HORIZONTAL, false]
              : side === TOP
                ? [VERTICAL, true]
                : side === BOTTOM
                  ? [VERTICAL, false]
                  : null;

    return res ? { orientation: res[0], swap: res[1] } : null;
}
