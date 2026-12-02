import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import type { Entity } from '../ecs.js';
import type { Ext } from '../extension.js';
import type { NodeStack } from '../node.js';

import * as geom from '../core/geom.js';
import { monitorID } from '../core/ids.js';
import * as exec from '../executor.js';
import { Fork } from '../fork.js';
// import * as Ecs from './ecs.js';
import * as GrabOp from '../grab_op.js';
import * as Lib from '../lib.js';
import { Log } from '../log.js';
import * as Node from '../node.js';
import { Tags } from '../tags.js';
import * as window from './g_shatter_window.js';
const { GShatterWindow } = window;

export enum Direction {
    Left,
    Up,
    Right,
    Down,
}

/** The keyboard's tiling mode: the user moves, resizes and swaps the focused window, and accepts or rejects it */
export class GnomeTilingMode {
    private keybindings;

    window: Entity | null = null;

    moving: boolean = false;
    resizing_window: boolean = false;

    private swap_window: Entity | null = null;

    queue: exec.ChannelExecutor<() => void> = new exec.ChannelExecutor();

    constructor(private readonly ext: Ext) {
        this.keybindings = {
            'management-orientation': () => this.toggle_orientation(),
            'tile-move-left': () => this.move_left(),
            'tile-move-down': () => this.move_down(),
            'tile-move-up': () => this.move_up(),
            'tile-move-right': () => this.move_right(),
            'tile-resize-left': () => this.resize(Direction.Left),
            'tile-resize-down': () => this.resize(Direction.Down),
            'tile-resize-up': () => this.resize(Direction.Up),
            'tile-resize-right': () => this.resize(Direction.Right),
            'tile-swap-left': () => this.swap_left(),
            'tile-swap-down': () => this.swap_down(),
            'tile-swap-up': () => this.swap_up(),
            'tile-swap-right': () => this.swap_right(),
            'tile-accept': () => this.accept(),
            'tile-reject': () => this.exit(),
            'toggle-stacking': () => this.toggle_stacking(),
        };
    }

    toggle_orientation() {
        const window = this.ext.get_focused_window();
        if (window && this.ext.gnome_forest) {
            this.ext.gnome_forest.toggle_orientation(window);
            this.ext.register_fn(() => window.request_activate(true));
        }
    }

    toggle_stacking() {
        this.ext.gnome_forest?.toggle_stacking();
        const win = this.ext.get_focused_window();
        if (win) this.overlay_watch(win);
    }

    rect(monitor: Mtk.Rectangle): Mtk.Rectangle | null {
        if (!this.ext.overlay.visible) return null;

        const columns = Math.floor(monitor.width / this.ext.sizes.column_size);
        const rows = Math.floor(monitor.height / this.ext.sizes.row_size);

        return monitor_rect(monitor, columns, rows);
    }

    change(
        overlay: St.Viewport | Mtk.Rectangle,
        rect: Mtk.Rectangle,
        dx: number,
        dy: number,
        dw: number,
        dh: number,
    ): GnomeTilingMode {
        const changed = new Mtk.Rectangle({
            x: overlay.x + dx * rect.width,
            y: overlay.y + dy * rect.height,
            width: overlay.width + dw * rect.width,
            height: overlay.height + dh * rect.height,
        });

        // Align to grid
        changed.x = Lib.round_increment(changed.x - rect.x, rect.width) + rect.x;
        changed.y = Lib.round_increment(changed.y - rect.y, rect.height) + rect.y;
        changed.width = Lib.round_increment(changed.width, rect.width);
        changed.height = Lib.round_increment(changed.height, rect.height);

        // Ensure that width is not too small
        if (changed.width < rect.width) {
            changed.width = rect.width;
        }

        // Ensure that height is not too small
        if (changed.height < rect.height) {
            changed.height = rect.height;
        }

        // Check that corrected Mtk.Rectangle fits on monitors
        const monitors = tile_monitors(changed);

        // Do not use change if there are no matching displays
        if (monitors.length == 0) return this;

        let min_x: number | null = null;
        let min_y: number | null = null;
        let max_x: number | null = null;
        let max_y: number | null = null;

        for (const monitor of monitors) {
            if (min_x === null || monitor.x < min_x) {
                min_x = monitor.x;
            }
            if (min_y === null || monitor.y < min_y) {
                min_y = monitor.y;
            }
            if (max_x === null || monitor.x + monitor.width > max_x) {
                max_x = monitor.x + monitor.width;
            }
            if (max_y === null || monitor.y + monitor.height < max_y) {
                max_y = monitor.y + monitor.height;
            }
        }

        if (
            // Do not use change if maxima cannot be found
            min_x === null
            || min_y === null
            || max_x === null
            || max_y === null
            // Prevent moving too far left
            || changed.x < min_x
            // Prevent moving too far right
            || changed.x + changed.width > max_x
            // Prevent moving too far up
            || changed.y < min_y
            // Prevent moving too far down
            || changed.y + changed.height > max_y
        )
            return this;

        overlay.x = changed.x;
        overlay.y = changed.y;
        overlay.width = changed.width;
        overlay.height = changed.height;

        return this;
    }

    unstack_from_fork(
        stack: NodeStack,
        focused: window.GShatterWindow,
        fork: Fork,
        left: Node.Node,
        right: Node.Node,
        is_left: boolean,
    ): Fork | null {
        if (!this.ext.gnome_forest) return null;

        const forest = this.ext.gnome_forest.forest;
        const new_fork = forest.create_fork(left, right, fork.area, fork.workspace, fork.monitor);

        if (is_left) {
            fork.left = Node.Node.fork(new_fork[0]);
        } else {
            fork.right = Node.Node.fork(new_fork[0]);
        }

        // Associate the new fork with its parent
        this.ext.gnome_forest.forest.parents.insert(new_fork[0], fork.entity);

        // Update parent assignments
        forest.on_attach(new_fork[0], focused.entity);
        for (const e of stack.entities) {
            forest.on_attach(new_fork[0], e);
        }

        return new_fork[1];
    }

    move(
        window: Entity | null,
        x: number,
        y: number,
        w: number,
        h: number,
        direction: Direction,
        focus: () => window.GShatterWindow | MonitorID | null,
    ) {
        if (!window) return;
        const win = this.ext.windows.get(window);
        if (!win) return;

        const place_pointer = () => {
            this.ext.register_fn(() => win.request_activate(true));
        };

        if (this.ext.gnome_forest && win.is_tilable()) {
            if (this.queue.length === 2) return;
            this.queue.send(() => {
                const focused = this.ext.get_focused_window();
                if (focused) {
                    // The window that the focused window is being moved onto
                    const move_to = focus();

                    this.moving = true;

                    if (this.ext.gnome_forest) {
                        const s = this.ext.gnome_forest.find_stack(focused.entity);
                        if (s) {
                            this.move_from_stack(s, focused, direction);
                            this.moving = false;
                            place_pointer();
                            return;
                        }
                    }

                    if (move_to !== null) this.move_auto(focused, move_to, direction === Direction.Left);
                    this.moving = false;
                    place_pointer();
                }
            });
        } else {
            this.swap_window = null;
            this.rect_by_active_area((_monitor, rect) => {
                this.change(this.ext.overlay, rect, x, y, w, h).change(this.ext.overlay, rect, 0, 0, 0, 0);
            });
        }
    }

    move_alongside_stack(
        [fork, branch, is_left]: [Fork, Node.Node<NodeStack>, boolean],
        focused: window.GShatterWindow,
        direction: Direction,
    ) {
        let new_fork: Fork | null = null;

        if (fork.is_toplevel && fork.smart_gapped) {
            fork.smart_gapped = false;
            const rect = this.ext.monitor_work_area(fork.monitor);

            rect.x += this.ext.sizes.gap_outer;
            rect.y += this.ext.sizes.gap_outer;
            rect.width -= this.ext.sizes.gap_outer * 2;
            rect.height -= this.ext.sizes.gap_outer * 2;

            fork.set_area(rect);
        }

        let orientation: Clutter.Orientation, reverse: boolean;

        const { HORIZONTAL, VERTICAL } = Clutter.Orientation;

        switch (direction) {
            case Direction.Left:
                orientation = HORIZONTAL;
                reverse = false;
                break;
            case Direction.Right:
                orientation = HORIZONTAL;
                reverse = true;
                break;
            case Direction.Up:
                orientation = VERTICAL;
                reverse = false;
                break;
            case Direction.Down:
                orientation = VERTICAL;
                reverse = true;
                break;
        }

        if (!this.ext.gnome_forest) return;

        const inner = branch.inner;
        Node.stack_remove(this.ext.gnome_forest.forest, inner, focused.entity);
        this.ext.gnome_forest.detach_window(focused.entity);

        focused.stack = null;

        if (fork.right) {
            let left, right;
            if (reverse) {
                left = branch;
                right = Node.Node.window(focused.entity);
            } else {
                left = Node.Node.window(focused.entity);
                right = branch;
            }

            new_fork = this.unstack_from_fork(branch.inner, focused, fork, left, right, is_left);
        } else if (reverse) {
            fork.right = Node.Node.window(focused.entity);
        } else {
            fork.right = fork.left;
            fork.left = Node.Node.window(focused.entity);
        }

        const modifier = new_fork ?? fork;
        modifier.set_orientation(orientation);
        this.ext.gnome_forest.forest.on_attach(modifier.entity, focused.entity);
        this.ext.gnome_forest.tile(fork, fork.area);
        this.overlay_watch(focused);
    }

    move_from_stack(
        [fork, branch, is_left]: [Fork, Node.Node<NodeStack>, boolean],
        focused: window.GShatterWindow,
        direction: Direction,
        force_detach: boolean = false,
    ) {
        if (!this.ext.gnome_forest) return;

        const inner = branch.inner;

        if (inner.entities.length === 1) {
            this.ext.gnome_forest.toggle_stacking();
            this.overlay_watch(focused);
            return;
        }

        let new_fork: Fork | null = null;

        if (fork.is_toplevel && fork.smart_gapped) {
            fork.smart_gapped = false;
            const rect = this.ext.monitor_work_area(fork.monitor);

            rect.x += this.ext.sizes.gap_outer;
            rect.y += this.ext.sizes.gap_outer;
            rect.width -= this.ext.sizes.gap_outer * 2;
            rect.height -= this.ext.sizes.gap_outer * 2;

            fork.set_area(rect);
        }

        const forest = this.ext.gnome_forest.forest;
        const fentity = focused.entity;

        const detach = (orientation: Clutter.Orientation, reverse: boolean) => {
            if (!this.ext.gnome_forest) return;
            focused.stack = null;

            if (fork.right) {
                let left, right;
                if (reverse) {
                    left = branch;
                    right = Node.Node.window(fentity);
                } else {
                    left = Node.Node.window(fentity);
                    right = branch;
                }

                new_fork = this.unstack_from_fork(inner, focused, fork, left, right, is_left);
            } else if (reverse) {
                fork.right = Node.Node.window(fentity);
            } else {
                fork.right = fork.left;
                fork.left = Node.Node.window(fentity);
            }

            const modifier = new_fork ?? fork;
            modifier.set_orientation(orientation);
            forest.on_attach(modifier.entity, fentity);
            this.ext.gnome_forest.tile(fork, fork.area);
            this.overlay_watch(focused);
        };

        switch (direction) {
            case Direction.Left:
                if (force_detach) {
                    Node.stack_remove(forest, inner, fentity);
                    detach(Clutter.Orientation.HORIZONTAL, false);
                } else if (!Node.stack_move_left(this.ext, forest, inner, fentity)) {
                    detach(Clutter.Orientation.HORIZONTAL, false);
                }

                this.ext.gnome_forest.update_stack(inner);
                break;

            case Direction.Right:
                if (force_detach) {
                    Node.stack_remove(forest, inner, fentity);
                    detach(Clutter.Orientation.HORIZONTAL, true);
                } else if (!Node.stack_move_right(this.ext, forest, inner, fentity)) {
                    detach(Clutter.Orientation.HORIZONTAL, true);
                }

                this.ext.gnome_forest.update_stack(inner);
                break;

            case Direction.Up:
                Node.stack_remove(forest, inner, fentity);
                detach(Clutter.Orientation.VERTICAL, false);
                break;

            case Direction.Down:
                Node.stack_remove(forest, inner, fentity);
                detach(Clutter.Orientation.VERTICAL, true);
                break;
        }

        this.ext.gnome_forest.dissolve_single_stack(inner);
    }

    move_auto_(
        mov1: Mtk.Rectangle,
        mov2: Mtk.Rectangle,
        callback: (m: Mtk.Rectangle, a: Mtk.Rectangle, mov: Mtk.Rectangle) => boolean,
    ) {
        if (this.ext.gnome_forest && this.window) {
            const entity = this.ext.gnome_forest.attached.get(this.window);
            if (entity) {
                const fork = this.ext.gnome_forest.forest.forks.get(entity);
                const window = this.ext.windows.get(this.window);

                if (!fork || !window) return;

                const workspace_id = this.ext.workspace_id(window);

                const toplevel = this.ext.gnome_forest.forest.find_toplevel(workspace_id);

                if (!toplevel) return;

                const topfork = this.ext.gnome_forest.forest.forks.get(toplevel);

                if (!topfork) return;

                const toparea = topfork.area;

                const before = window.frame();

                const grab_op = new GrabOp.GrabOp(this.window, before);

                const crect = grab_op.rect.copy();

                const resize = (
                    mov: Mtk.Rectangle,
                    func: (m: Mtk.Rectangle, a: Mtk.Rectangle, mov: Mtk.Rectangle) => boolean,
                ) => {
                    if (func(toparea, crect, mov) || crect.equal(grab_op.rect)) return;

                    this.ext.gnome_forest!.forest.resize(
                        this.ext,
                        entity,
                        fork,
                        this.window!,
                        grab_op.operation(crect),
                        crect,
                    );
                    grab_op.rect = crect.copy();
                };

                resize(mov1, callback);
                resize(mov2, callback);

                this.ext.gnome_forest.forest.arrange(this.ext, fork.workspace);

                this.ext.register_fn(() => this.ext.set_overlay(window.frame()));
            }
        }
    }

    overlay_watch(window: window.GShatterWindow) {
        this.ext.register_fn(() => {
            this.ext.set_overlay(window.frame());
            window.request_activate(false);
        });
    }

    rect_by_active_area(callback: (monitor: Mtk.Rectangle, area: Mtk.Rectangle) => void) {
        if (this.window) {
            const monitor_id = this.ext.monitors.get(this.window);
            if (monitor_id) {
                const monitor = this.ext.monitor_work_area(monitor_id[0]);
                const rect = this.rect(monitor);

                if (rect) {
                    callback(monitor, rect);
                }
            }
        }
    }

    resize_auto(direction: Direction) {
        let mov1: [number, number, number, number], mov2: [number, number, number, number];

        const hrow = 64;
        const hcolumn = 64;

        switch (direction) {
            case Direction.Left:
                mov1 = [hrow, 0, -hrow, 0];
                mov2 = [0, 0, -hrow, 0];
                break;
            case Direction.Right:
                mov1 = [0, 0, hrow, 0];
                mov2 = [-hrow, 0, hrow, 0];
                break;
            case Direction.Up:
                mov1 = [0, hcolumn, 0, -hcolumn];
                mov2 = [0, 0, 0, -hcolumn];
                break;
            case Direction.Down:
                mov1 = [0, 0, 0, hcolumn];
                mov2 = [0, -hcolumn, 0, hcolumn];
                break;
        }

        this.move_auto_(
            new Mtk.Rectangle({ x: mov1[0], y: mov1[1], width: mov1[2], height: mov1[3] }),
            new Mtk.Rectangle({ x: mov2[0], y: mov2[1], width: mov2[2], height: mov2[3] }),
            (work_area, crect, mov) => {
                geom.add(crect, mov);
                const before = crect.copy();
                geom.clamp(crect, work_area);
                const diff = geom.diff(before, crect);
                geom.add(crect, Mtk.Rectangle.new(0, 0, -diff.x, -diff.y));
                return false;
            },
        );
    }

    move_auto(
        focused: window.GShatterWindow,
        move_to: window.GShatterWindow | MonitorID,
        stack_from_left: boolean = true,
    ) {
        let watching: window.GShatterWindow | null = null;

        const gnome_forest = this.ext.gnome_forest;
        if (gnome_forest) {
            if (move_to instanceof GShatterWindow) {
                // Check if we are moving onto a stack, and if so, move into the stack.
                const stack_info = gnome_forest.find_stack(move_to.entity);
                if (stack_info) {
                    const [stack_fork, branch] = stack_info;
                    const stack = branch.inner;

                    const placement = { auto: 0 } as const;

                    focused.ignore_detach = true;
                    gnome_forest.detach_window(focused.entity);

                    gnome_forest.forest.on_attach(stack_fork.entity, focused.entity);
                    gnome_forest.update_stack(stack);

                    gnome_forest.tile(stack_fork, stack_fork.area);

                    focused.ignore_detach = true;
                    gnome_forest.detach_window(focused.entity);
                    gnome_forest.attach_to_window(move_to, focused, placement, stack_from_left);
                    watching = focused;
                } else {
                    const parent = gnome_forest.windows_are_siblings(focused.entity, move_to.entity);
                    if (parent) {
                        const fork = gnome_forest.forest.forks.get(parent);
                        if (fork) {
                            if (!fork.right) {
                                Log.error('move_auto: detected as sibling, but fork lacks right branch');
                                return;
                            }

                            if (fork.left.inner.kind === Node.NodeKind.STACK) {
                                Node.stack_remove(gnome_forest.forest, fork.left.inner, focused.entity);
                                focused.stack = null;
                            } else {
                                const temp = fork.right;

                                fork.right = fork.left;
                                fork.left = temp;

                                gnome_forest.tile(fork, fork.area);
                                watching = focused;
                            }
                        }
                    }

                    if (!watching) {
                        const movement = { src: focused.meta.get_frame_rect() };

                        focused.ignore_detach = true;
                        gnome_forest.detach_window(focused.entity);
                        gnome_forest.attach_to_window(move_to, focused, movement, false);
                        watching = focused;
                    }
                }
            } else {
                focused.ignore_detach = true;
                gnome_forest.detach_window(focused.entity);
                gnome_forest.attach_to_workspace(focused, [move_to, this.ext.active_workspace()]);
                watching = focused;
            }
        }

        if (watching) {
            this.overlay_watch(watching);
        } else {
            this.ext.set_overlay(focused.frame());
        }
    }

    move_left(window?: Entity) {
        this.move(
            window ?? this.window,
            -1,
            0,
            0,
            0,
            Direction.Left,
            move_window_or_monitor(
                this.ext,
                this.ext.focus_selector.left.bind(this.ext.focus_selector),
                Meta.DisplayDirection.LEFT,
            ),
        );
    }

    move_down(window?: Entity) {
        this.move(
            window ?? this.window,
            0,
            1,
            0,
            0,
            Direction.Down,
            move_window_or_monitor(
                this.ext,
                this.ext.focus_selector.down.bind(this.ext.focus_selector),
                Meta.DisplayDirection.DOWN,
            ),
        );
    }

    move_up(window?: Entity) {
        this.move(
            window ?? this.window,
            0,
            -1,
            0,
            0,
            Direction.Up,
            move_window_or_monitor(
                this.ext,
                this.ext.focus_selector.up.bind(this.ext.focus_selector),
                Meta.DisplayDirection.UP,
            ),
        );
    }

    move_right(window?: Entity) {
        this.move(
            window ?? this.window,
            1,
            0,
            0,
            0,
            Direction.Right,
            move_window_or_monitor(
                this.ext,
                this.ext.focus_selector.right.bind(this.ext.focus_selector),
                Meta.DisplayDirection.RIGHT,
            ),
        );
    }

    resize(direction: Direction) {
        if (!this.window) return;
        this.resizing_window = true;

        if (this.ext.gnome_forest && !this.ext.contains_tag(this.window, Tags.Floating)) {
            this.resize_auto(direction);
        } else {
            let array: [number, number, number, number];
            switch (direction) {
                case Direction.Down:
                    array = [0, 0, 0, 1];
                    break;
                case Direction.Left:
                    array = [0, 0, -1, 0];
                    break;
                case Direction.Up:
                    array = [0, 0, 0, -1];
                    break;
                case Direction.Right:
                    array = [0, 0, 1, 0];
                    break;
            }

            const [x, y, w, h] = array;

            this.swap_window = null;
            this.rect_by_active_area((_monitor, rect) => {
                this.change(this.ext.overlay, rect, x, y, w, h).change(this.ext.overlay, rect, 0, 0, 0, 0);
            });
        }

        this.resizing_window = false;
    }

    swap(selector: window.GShatterWindow | null) {
        if (selector) {
            this.ext.set_overlay(selector.frame());
            this.swap_window = selector.entity;
        }
    }

    swap_left() {
        if (this.swap_window) {
            this.ext.windows.with(this.swap_window, window => {
                this.swap(this.ext.focus_selector.left(this.ext, window));
            });
        } else {
            this.swap(this.ext.focus_selector.left(this.ext, null));
        }
    }

    swap_down() {
        if (this.swap_window) {
            this.ext.windows.with(this.swap_window, window => {
                this.swap(this.ext.focus_selector.down(this.ext, window));
            });
        } else {
            this.swap(this.ext.focus_selector.down(this.ext, null));
        }
    }

    swap_up() {
        if (this.swap_window) {
            this.ext.windows.with(this.swap_window, window => {
                this.swap(this.ext.focus_selector.up(this.ext, window));
            });
        } else {
            this.swap(this.ext.focus_selector.up(this.ext, null));
        }
    }

    swap_right() {
        if (this.swap_window) {
            this.ext.windows.with(this.swap_window, window => {
                this.swap(this.ext.focus_selector.right(this.ext, window));
            });
        } else {
            this.swap(this.ext.focus_selector.right(this.ext, null));
        }
    }

    enter() {
        if (!this.window) {
            const win = this.ext.get_focused_window();
            if (!win) return;

            this.window = win.entity;

            if (win.is_maximized()) {
                win.meta.unmaximize();
            }

            // Set overlay to match window
            this.ext.set_overlay(win.frame());
            this.ext.overlay.visible = true;

            if (!this.ext.gnome_forest || this.ext.contains_tag(win.entity, Tags.Floating)) {
                // Make sure overlay is valid
                this.rect_by_active_area((_monitor, rect) => {
                    this.change(this.ext.overlay, rect, 0, 0, 0, 0);
                });
            }

            this.ext.keybindings.disable(this.ext.keybindings.window_focus).enable(this.keybindings);
        }
    }

    accept() {
        if (this.window) {
            const meta = this.ext.windows.get(this.window);
            if (meta) {
                let tree_swapped = false;

                if (this.swap_window) {
                    const meta_swap = this.ext.windows.get(this.swap_window);
                    if (meta_swap) {
                        if (this.ext.gnome_forest) {
                            tree_swapped = true;
                            this.ext.gnome_forest.attach_swap(this.swap_window, this.window);
                        } else {
                            this.ext.size_signals_block(meta_swap);

                            meta_swap.move(meta.frame(), () => {
                                this.ext.size_signals_unblock(meta_swap);
                            });
                        }

                        this.ext.register_fn(() => meta.request_activate(true));
                    }
                }

                if (!tree_swapped) {
                    this.ext.size_signals_block(meta);
                    const overlay = this.ext.overlay;
                    const movement = new Mtk.Rectangle({
                        x: overlay.x,
                        y: overlay.y,
                        width: overlay.width,
                        height: overlay.height,
                    });
                    meta.move(movement, () => {
                        this.ext.size_signals_unblock(meta);
                    });
                }
            }
        }

        this.swap_window = null;

        this.exit();
    }

    exit() {
        this.queue.clear();

        if (this.window) {
            this.window = null;

            // Disable overlay
            this.ext.overlay.visible = false;

            // Disable tiling keybindings
            this.ext.keybindings.disable(this.keybindings).enable(this.ext.keybindings.window_focus);
        }
    }

    snap(win: window.GShatterWindow) {
        const mon_geom = this.ext.monitor_work_area(win.monitor_id());
        const rect = win.frame();
        const columns = Math.floor(mon_geom.width / this.ext.sizes.column_size);
        const rows = Math.floor(mon_geom.height / this.ext.sizes.row_size);
        this.change(rect, monitor_rect(mon_geom, columns, rows), 0, 0, 0, 0);

        win.move(rect);

        this.ext.snapped.insert(win.entity, true);
    }
}

function locate_monitor(
    win: window.GShatterWindow,
    direction: Meta.DisplayDirection,
): [MonitorID, Mtk.Rectangle] | null {
    if (!win.actor_exists()) return null;

    const from = win.monitor_id();
    const ref = win.meta.get_work_area_for_monitor(from);
    const n_monitors = global.display.get_n_monitors();

    const { UP, DOWN, LEFT } = Meta.DisplayDirection;

    let origin: [number, number];
    let exclude: (rect: Mtk.Rectangle) => boolean;

    if (direction === UP) {
        origin = [ref.x + ref.width / 2, ref.y];
        exclude = (rect: Mtk.Rectangle) => {
            return rect.y > ref.y;
        };
    } else if (direction === DOWN) {
        origin = [ref.x + ref.width / 2, ref.y + ref.height];
        exclude = (rect: Mtk.Rectangle) => rect.y < ref.y;
    } else if (direction === LEFT) {
        origin = [ref.x, ref.y + ref.height / 2];
        exclude = (rect: Mtk.Rectangle) => rect.x > ref.x;
    } else {
        origin = [ref.x + ref.width, ref.y + ref.height / 2];
        exclude = (rect: Mtk.Rectangle) => rect.x < ref.x;
    }

    let next: [MonitorID, number, Mtk.Rectangle] | null = null;

    for (let mon = 0; mon < n_monitors; mon += 1) {
        if (mon === from) continue;

        const work_area = win.meta.get_work_area_for_monitor(mon);

        if (exclude(work_area)) continue;

        const weight = geom.shortest_side(origin, work_area);

        if (next === null || next[1] > weight) {
            next = [monitorID(mon), weight, work_area];
        }
    }

    return next ? [next[0], next[2]] : null;
}

function monitor_rect(monitor: Mtk.Rectangle, columns: number, rows: number): Mtk.Rectangle {
    let tile_width = monitor.width / columns;
    let tile_height = monitor.height / rows;

    // Anything above 21:9 is considered ultrawide
    if (monitor.width * 9 >= monitor.height * 21) {
        tile_width /= 2;
    }

    // Anything below 9:21 is probably a rotated ultrawide
    if (monitor.height * 9 >= monitor.width * 21) {
        tile_height /= 2;
    }

    return new Mtk.Rectangle({ x: monitor.x, y: monitor.y, width: tile_width, height: tile_height });
}

function move_window_or_monitor(
    ext: Ext,
    method: (ext: Ext, window: window.GShatterWindow | null) => window.GShatterWindow | null,
    direction: Meta.DisplayDirection,
): () => window.GShatterWindow | MonitorID | null {
    return () => {
        let next_window = method.call(ext.focus_selector, ext, null);
        next_window = next_window && next_window.actor_exists() ? next_window : null;

        // Check if a display exists between the next window and the focused window.
        const focus = ext.get_focused_window();
        if (focus) {
            // Return display number if the next window didn't exist.
            const next_monitor = locate_monitor(focus, direction);
            if (!next_window) return next_monitor ? next_monitor[0] : null;

            // If no monitor found, or next window is on the same display, pick the window.
            if (!next_monitor || focus.monitor_id() == next_window.monitor_id()) return next_window;

            // If the next window is not contained within the next display, return the display.
            return next_monitor[1].contains_rect(next_window.frame()) ? next_window : next_monitor[0];
        }

        return next_window;
    };
}

function tile_monitors(rect: Mtk.Rectangle): Array<Mtk.Rectangle> {
    const total_size = (a: Mtk.Rectangle, b: Mtk.Rectangle): number => a.width * a.height - b.width * b.height;

    const workspace = global.workspace_manager.get_active_workspace();
    return Main.layoutManager.monitors
        .map((_mon, i: number) => workspace.get_work_area_for_monitor(i))
        .filter((monitor: Mtk.Rectangle) => {
            return (
                rect.x + rect.width > monitor.x
                && rect.y + rect.height > monitor.y
                && rect.x < monitor.x + monitor.width
                && rect.y < monitor.y + monitor.height
            );
        })
        .sort(total_size);
}
