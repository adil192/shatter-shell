import type { Misc } from '@girs/gnome-shell';
import type GObject from 'gi://GObject';
import type Mtk from 'gi://Mtk';
import type Shell from 'gi://Shell';

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import type { Signals } from '../../core/signals.js';
import type { Ext } from '../../extension.js';

import {
    WindowFullscreenChanged,
    WindowMaximizeChanged,
    WindowMinimizeChanged,
    WindowMoveDue,
    WindowResized,
    WindowWorkspaceChanged,
} from '../../core/events/events.js';
import * as geom from '../../core/geom.js';
import { monitorID } from '../../core/ids.js';
import { focus_after_close } from '../../core/windows/focus_after_close.js';
import { Log } from '../../log.js';
import { GShatterWindow, window_tracker } from './g_shatter_window.js';
import { WindowCreated } from './window_created.js';

const { modalActorFocusStack, overview } = Main;
const sessionMode = Main.sessionMode as typeof Main.sessionMode & { isLocked?: boolean };
const display = global.display;
const wim = global.window_manager;
const wom = global.workspace_manager;

/** The windows the extension manages, and mutter's signals about them */
export class GnomeWindows {
    /** Every window the extension manages, by its id */
    windows: Map<WindowId, GShatterWindow> = new Map();

    /** The debounce timers of the windows' size changes */
    size_requests: Map<GObject.Object, SignalID> = new Map();

    constructor(private readonly ext: Ext) {}

    active_window_list(): Array<GShatterWindow> {
        const workspace = wom.get_active_workspace();
        return this.tab_list(Meta.TabList.NORMAL_ALL, workspace);
    }

    /** Connects to a window signal and records it in the window's signals and tilable signals. */
    connect_meta(win: GShatterWindow, signal: keyof Meta.Window.SignalSignatures, callback: () => void): number {
        const id = win.meta.connect(signal, () => {
            if (win.actor_exists()) callback();
        });

        win.signals.push(id);
        win.tilable_signals.push(id);

        return id;
    }

    /**
     * Connects an event that only calls `func` if the window isn't {@link GShatterWindow.blocked}.
     *
     * See also {@link size_signals_block} and {@link size_signals_unblock}.
     */
    connect_size_signal(win: GShatterWindow, signal: keyof Meta.Window.SignalSignatures, func: () => void): number {
        return this.connect_meta(win, signal, () => {
            if (!win.blocked) func();
        });
    }

    connect_tilable_window_signals(win: GShatterWindow) {
        const debounce_size_event = () => {
            const old = this.size_requests.get(win.meta) ?? 0;
            if (old) {
                GLib.source_remove(old);
            }

            const new_s = GLib.timeout_add(GLib.PRIORITY_LOW, 150, () => {
                this.ext.gnome_events.register(new WindowResized(win));
                this.size_requests.delete(win.meta);
                return GLib.SOURCE_REMOVE;
            });
            this.size_requests.set(win.meta, new_s);
        };

        this.connect_meta(win, 'workspace-changed', () => {
            this.ext.gnome_events.register(new WindowWorkspaceChanged(win));
        });
        this.connect_meta(win, 'notify::main-monitor', () => {
            if (win.grab) return; // Don't try to move window when user is dragging it
            this.ext.gnome_events.register(new WindowWorkspaceChanged(win));
        });

        this.connect_size_signal(win, 'size-changed', debounce_size_event);
        this.connect_size_signal(win, 'position-changed', debounce_size_event);

        this.connect_size_signal(win, 'notify::minimized', () => {
            this.ext.gnome_events.register(new WindowMinimizeChanged(win));
        });
    }

    disconnect_tilable_window_signals(win: GShatterWindow) {
        for (const signal of win.tilable_signals) {
            win.meta.disconnect(signal);

            const i = win.signals.indexOf(signal);
            if (i !== -1) win.signals.splice(i, 1);
        }
        win.tilable_signals = [];
    }

    get_focused_window(): GShatterWindow | null {
        const meta = display.get_focus_window() as Meta.Window | null;
        return meta ? this.get_window(meta) : null;
    }

    get_window(meta: Meta.Window): GShatterWindow | null {
        const window_id = this.window_id(meta);
        return window_id === null ? null : (this.windows.get(window_id) ?? null);
    }

    on_destroy(win: WindowId) {
        // Exit tiling adjustment mode on window destroy.
        if (this.ext.gnome_tiling_mode.window !== null && win == this.ext.gnome_tiling_mode.window)
            this.ext.gnome_tiling_mode.exit();

        this.ext.focus_history.forget(win);

        const window = this.windows.get(win);
        if (!window) return;

        const stack = window.stack;

        window.destroying = true;

        window.destroy_border();

        // Disconnect all signals on this window
        for (const signal of window.signals) window.meta.disconnect(signal);
        window.signals = [];
        window.tilable_signals = [];

        if (this.ext.gnome_forest) this.ext.gnome_forest.detach_window(window);

        // If the closed window was in a stack, keep the focus in the stack
        if (this.ext.gnome_forest && stack !== null) {
            const prev = this.ext.focus_history.current;
            const current = prev === null ? null : (this.windows.get(prev) ?? null);
            const next = focus_after_close(stack, win, current);
            if (next) {
                this.ext.focus_history.restart_from(next.id);
                GShatterWindow.of(next).request_activate();
            }
        }

        this.forget_window(win);
    }

    forget_window(win: WindowId) {
        this.movements.delete(win);
        this.ext.gnome_tiling_mode.snapped.delete(win);
        this.windows.delete(win);
    }

    on_window_create(window: Meta.Window, actor: Meta.WindowActor, is_new_window: boolean) {
        const win = this.get_window(window);
        if (!win) return;

        if (is_new_window) {
            win.dont_animate_next_movement();
            actor.connect('first-frame', () => {
                if (!this.movements.has(win.id)) win.maybe_animate_next_movement();
            });
        }

        this.ext.signals.connect_with(actor, () =>
            actor.connect('destroy', () => {
                this.on_destroy(win.id);
                this.ext.signals.forget_source(actor);
            }),
        );

        // Disconnect any preexisting signals
        for (const signal of win.signals) win.meta.disconnect(signal);
        win.signals = [];
        win.tilable_signals = [];
        win.was_tilable = false;

        // Connect window signals
        win.bind_window_events();
        win.reconsider_tiling(false);
    }

    size_signals_block(win: GShatterWindow) {
        win.blocked = true;
    }

    size_signals_unblock(win: GShatterWindow) {
        win.blocked = false;
    }

    tab_list(tablist: Meta.TabList, workspace: Meta.Workspace | null): Array<GShatterWindow> {
        const windows = display.get_tab_list(tablist, workspace);

        const matched = [];

        for (const window of windows) {
            const win = this.get_window(window);
            if (win) matched.push(win);
        }

        return matched;
    }

    /** The id of a Meta.Window's managed window, which starts managing it if it should */
    window_id(meta: Meta.Window): WindowId | null {
        const window_id = meta.get_stable_sequence();
        if (this.windows.has(window_id)) return window_id;

        const actor = meta.get_compositor_private<Meta.WindowActor | null>();
        if (!actor) return null;

        // Only permit normal, dialog, and modal dialogs
        const window_type = meta.get_window_type();
        if (
            window_type !== Meta.WindowType.NORMAL
            && window_type !== Meta.WindowType.DIALOG
            && window_type !== Meta.WindowType.MODAL_DIALOG
        ) {
            return null;
        }

        const window_app = window_tracker.get_window_app(meta) as Shell.App | null;
        if (!window_app) return null;

        const win = new GShatterWindow(window_id, meta, window_app, this.ext);
        this.windows.set(window_id, win);

        const grab_focus = () => {
            this.when_movements_empty(() => {
                const window = this.windows.get(window_id);
                if (window) this.ext.gnome_events.register_fn(() => window.request_activate(false));
            });
        };

        if (this.ext.gnome_forest && !win.meta.minimized && win.is_tilable()) {
            const id = actor.connect('first-frame', () => {
                this.ext.gnome_forest?.auto_tile(win, this.ext.init);
                grab_focus();
                actor.disconnect(id);
            });
        } else {
            grab_focus();
        }

        return window_id;
    }

    /** Returns the tilable window(s) that the mouse pointer is currently hovering above. */
    *windows_at_pointer(cursor: Mtk.Rectangle, monitor: MonitorID, workspace: WorkspaceID) {
        for (const window of this.windows.values()) {
            if (!window.actor_exists() || window.monitor_id() != monitor || window.workspace_id() != workspace)
                continue;
            if (window.is_tilable() && window.frame().contains_rect(cursor)) yield window;
        }
    }

    /** Triggered when a window has been focused */
    on_focused(win: GShatterWindow) {
        // Track history of focused windows, but do not permit duplicates.
        this.ext.focus_history.focused(win.id, this.ext.gnome_workspaces.active_workspace());

        this.size_signals_unblock(win);

        if (this.ext.gnome_exceptions.picking) {
            this.ext.gnome_exceptions.add(win);
        }

        // Update the active tab in the stack.
        if (null !== this.ext.gnome_forest && null !== win.stack) {
            win.stack.activate(win.id);
        }

        this.unmaximize_workspace(win);

        this.show_border_on_focused();

        const previous = this.ext.focus_history.previous;
        if (this.ext.gnome_forest && win.is_tilable() && previous !== null) {
            const prev = this.windows.get(previous);
            const is_attached = (prev?.leaf ?? null) !== null;

            if (
                prev
                && prev !== win
                && is_attached
                && prev.actor_exists()
                && prev.name() !== win.name()
                && prev.workspace_id() === win.workspace_id()
            ) {
                if (prev.frame().contains_rect(win.frame())) {
                    if (prev.is_maximized()) {
                        prev.meta.unmaximize();
                    }
                } else if (prev.stack != null) {
                    prev.meta.unmaximize();
                }
            }
        }

        if (this.ext.conf.log_on_focus) {
            let msg =
                `focused Window(${win.id}) {\n`
                + `  class: "${win.meta.get_wm_class()}",\n`
                + `  monitor: ${win.monitor_id()},\n`
                + `  name: ${win.name()},\n`
                + `  frame: ${geom.fmt(win.frame())},\n`
                + `  workspace: ${win.workspace_id()},\n`
                + `  stacked: ${win.stack !== null},\n`;

            if (this.ext.gnome_forest) {
                msg += `  fork: (${win.leaf?.parent?.id ?? null}),\n`;
            }

            Log.debug(msg + '}');
        }
    }

    show_border_on_focused() {
        const focus = this.get_focused_window();
        for (const win of this.windows.values()) {
            if (win != focus) win.hide_border();
        }
        if (focus) focus.show_border();
    }

    hide_all_borders() {
        for (const win of this.windows.values()) {
            win.hide_border();
        }
    }

    destroy_all_borders() {
        for (const win of this.windows.values()) {
            win.destroy_border();
        }
        GShatterWindow.remove_timeouts();
    }

    maximized_on_active_display(): boolean {
        const aws = this.workspace_id();
        for (const window of this.windows.values()) {
            if (!window.actor_exists()) continue;

            const wws = this.workspace_id(window);
            if (aws[0] === wws[0] && aws[1] === wws[1]) {
                if (window.is_maximized()) return true;
            }
        }

        return false;
    }

    /** Unmaximize any maximized windows on the same workspace. */
    unmaximize_workspace(win: GShatterWindow) {
        if (this.ext.gnome_forest) {
            if (!win.is_tilable()) {
                return;
            }

            const mon = win.monitor_id();
            const work = win.workspace_id();

            for (const compare of this.windows.values()) {
                const is_same_space = compare.monitor_id() === mon && compare.workspace_id() === work;

                if (is_same_space && !compare.floating && compare.is_maximized() && win.id !== compare.id) {
                    compare.meta.unmaximize();
                }
            }
        }
    }

    /** Connects mutter's signals about windows */
    attach(signals: Signals<GObject.Object | Misc.signals.EventEmitter>) {
        signals.connect_with(wim, () =>
            wim.connect('size-change', (_, actor, event) => {
                if (!this.ext.gnome_forest) return;

                const meta = actor.get_meta_window();
                if (!meta) return;
                const win = this.get_window(meta);
                if (!win) return;

                switch (event) {
                    case Meta.SizeChange.MAXIMIZE:
                    case Meta.SizeChange.UNMAXIMIZE:
                        win.dont_animate_next_movement();
                        this.ext.gnome_events.register(new WindowMaximizeChanged(win));
                        break;
                    case Meta.SizeChange.FULLSCREEN:
                    case Meta.SizeChange.UNFULLSCREEN:
                        win.dont_animate_next_movement();
                        this.ext.gnome_events.register(new WindowFullscreenChanged(win));
                        break;
                    case Meta.SizeChange.MONITOR_MOVE:
                        // TODO(adil192): Consider removing `notify::main-monitor` listener from window and emitting the `WindowEventType.Workspace` event here. Must not regress https://github.com/adil192/shatter-shell/issues/98
                        break;
                }
            }),
        );

        signals.connect_with(this.ext.settings.ext, settings =>
            settings.connect('changed::active-hint', () => this.show_border_on_focused()),
        );

        signals.connect_with(overview, () =>
            overview.connect('hiding', () => {
                const window = this.get_focused_window();
                if (window) {
                    this.on_focused(window);
                }
            }),
        );

        signals.connect_with(display, () =>
            display.connect('window-created', (_, window) => {
                this.ext.gnome_events.register(new WindowCreated(window, true));
            }),
        );

        signals.connect_with(wim, () =>
            wim.connect('switch-workspace', () => {
                this.hide_all_borders();
            }),
        );
    }

    /** Follows the focused window. Connected once the work areas are known. */
    attach_focus(signals: Signals<GObject.Object | Misc.signals.EventEmitter>) {
        signals.connect_with(display, () =>
            display.connect('notify::focus-window', () => {
                // Disallow refocus if a modal window is active
                if (Main.modalCount !== 0 && modalActorFocusStack.length) {
                    const { actor } = modalActorFocusStack[0]!;
                    if (!('style_class' in actor)) return;
                    if (actor.style_class !== 'switcher-popup') return;
                }

                const refocus_tiled_window = () => {
                    // Re-focus a window that was unfocused.
                    let window: GShatterWindow | null = null;
                    for (const window_id of this.ext.focus_history.recent()) {
                        window = this.windows.get(window_id) ?? null;
                        if (window) break;
                    }

                    if (window && window.same_monitor() && window.same_workspace() && !window.meta.minimized) {
                        window.request_activate(false);
                    } else {
                        this.hide_all_borders();
                    }
                };

                // Delay in case the focused window was not focused yet.
                // Note: Fixes Intellij IDE windows.
                this.ext.gnome_events.register_fn(() => {
                    const meta_window = global.display.get_focus_window() as Meta.Window | null;

                    if (meta_window) {
                        const shell_window = this.get_window(meta_window);

                        if (shell_window) {
                            // Avoid re-focusing a window that's already focused.
                            if (!this.ext.focus_history.is_current(shell_window.id) && !shell_window.meta.minimized) {
                                this.on_focused(shell_window);
                            }
                        } else if (!meta_window.is_override_redirect()) {
                            // Prevent focusing desktop extension in auto-tiler mode
                            if (this.ext.gnome_forest && meta_window.window_type === Meta.WindowType.DESKTOP) {
                                refocus_tiled_window();
                            } else {
                                // This section fixes Steam's sub-menus.
                                meta_window.activate(global.get_current_time());
                            }
                        }
                    } else if (this.ext.gnome_forest) {
                        refocus_tiled_window();
                    }
                });
            }),
        );

        const window = this.get_focused_window();
        if (window) {
            this.on_focused(window);
        }
    }

    /** Manages the windows that are already open */
    manage_existing() {
        // Find any new available windows
        this.tab_list(Meta.TabList.NORMAL, null);

        // Re-register existing windows
        for (const window of this.windows.values()) {
            this.ext.gnome_events.register(new WindowCreated(window.meta, false));
        }
    }

    remember_place(window: WindowId) {
        const w = this.windows.get(window);
        if (w && w.prev_rect === null) {
            w.prev_rect = w.meta.get_frame_rect();
        }
    }

    restore_place(win: WindowId) {
        // Users can opt-out of restoring previous positions
        if (!this.ext.settings.get_untile_reset_windows()) return;
        // Extension gets temporarily disabled on lock screen, don't reset windows here.
        if (sessionMode.isLocked) return;

        const window = this.windows.get(win);
        if (window?.prev_rect && !window.ignore_detach) {
            this.queue_move(window, window.prev_rect);
            window.prev_rect = null;
        }
    }

    /** Handle window maximization notifications */
    on_maximize(win: GShatterWindow) {
        if (win.is_maximized()) {
            // Raise maximized to top so stacks won't appear over them.
            const actor = win.meta.get_compositor_private<Meta.WindowActor | null>();
            if (actor) global.window_group.set_child_above_sibling(actor, null);

            this.on_monitor_changed(win, () => {
                win.ignore_detach = true;
                this.ext.gnome_forest?.detach_window(win);
            });
        } else {
            // Retile on unmaximize after waiting for other events to complete, such as animations
            this.ext.gnome_events.register_fn(() => {
                if (this.ext.gnome_forest) {
                    const fork = win.leaf?.parent ?? null;
                    if (fork) this.ext.gnome_forest.tile(fork, fork.area);
                }
            });
        }
    }

    /** Handle window minimization notifications */
    on_minimize(win: GShatterWindow) {
        if (this.get_focused_window() == win && this.ext.settings.get_active_hint()) {
            if (win.meta.minimized) {
                win.hide_border();
            } else {
                this.show_border_on_focused();
            }
        }

        if (this.ext.gnome_forest) {
            if (win.meta.minimized) {
                if (!win.remember_return()) return;
                this.ext.gnome_forest.detach_window(win);
            } else if (!win.floating) {
                const gnome_forest = this.ext.gnome_forest;
                const place = win.take_return();
                if (place && 'left' in place) {
                    gnome_forest.forest.attach_fork(place.fork, win, place.left);
                    this.remember_place(win.id);
                    gnome_forest.tile(place.fork, place.fork.area);
                    return;
                } else if (place) {
                    this.remember_place(win.id);
                    place.tabs.insert(win, true);
                    place.tabs.activate(win.id);
                    gnome_forest.tile(place.fork, place.fork.area);
                    return;
                }

                this.ext.gnome_forest.auto_tile(win, false);
            }
        }
    }

    /** Handles the event of a window moving from one monitor to another. */
    on_monitor_changed(
        win: GShatterWindow,
        func: (exp_mon: MonitorID | null, act_mon: MonitorID, act_work: WorkspaceID) => void,
    ) {
        const actual_monitor = win.monitor_id();
        const actual_workspace = win.workspace_id();
        const [expected_monitor, expected_workspace] = this.placement(win);

        if (expected_monitor != actual_monitor || actual_workspace != expected_workspace) {
            func(expected_monitor, actual_monitor, actual_workspace);
        }
    }

    /** Called when a window changes workspace/monitor */
    on_workspace_changed(win: GShatterWindow) {
        if (this.ext.gnome_forest && !win.floating) {
            const id = this.workspace_id(win);
            const [monitor, workspace] = this.placement(win);
            const tiled = win.leaf !== null;
            if (!tiled || id[0] != monitor || id[1] != workspace) {
                win.ignore_detach = true;
                if (win.is_tilable()) {
                    this.ext.gnome_forest.detach_window(win);
                    this.ext.gnome_forest.attach_to_workspace(win, id);
                }
            }

            if (win.meta.minimized) {
                this.size_signals_block(win);
                win.meta.unminimize();
                this.size_signals_unblock(win);
            }
        }
    }

    /** Stores movements that have been queued */
    movements: Map<WindowId, Mtk.Rectangle> = new Map();

    /** Calls a function once windows are no longer queued for movement. */
    when_movements_empty(func: () => void) {
        if (this.movements.size === 0) {
            return func();
        }
        const source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => {
            if (this.movements.size === 0) {
                func();
                this.ext.timeouts.delete(source);
                return GLib.SOURCE_REMOVE;
            } else {
                return GLib.SOURCE_CONTINUE;
            }
        });
        this.ext.timeouts.add(source);
    }

    /** Applies the move queued for a window, animated or not as the settings and the window say */
    apply_move(window: GShatterWindow) {
        /** Validate that the window's actor still exists. */
        if (!window.actor_exists()) return;

        const movement = this.movements.get(window.id);
        this.movements.delete(window.id);
        if (!movement) return;

        const actor = window.meta.get_compositor_private<Meta.WindowActor | null>();
        if (!actor) {
            this.ext.gnome_forest?.detach_window(window);
            return;
        }

        if (window.shouldnt_animate_next_movement) {
            this.ext.window_animations.stop(actor);
            window.maybe_animate_next_movement();
        } else if (!this.ext.settings.get_animate_windows()) {
            this.ext.window_animations.stop(actor);
        } else {
            this.ext.window_animations.start(window, actor, movement);
        }

        window.meta.move_resize_frame(false, movement.x, movement.y, movement.width, movement.height);

        if (window.activate_after_move) {
            window.activate_after_move = false;
            window.request_activate();
        }
    }

    /** Queues a move of a window, applied once the main loop gets to it */
    queue_move(window: GShatterWindow, rect: Mtk.Rectangle) {
        this.movements.set(window.id, rect);
        this.ext.gnome_events.register(new WindowMoveDue(window));
    }

    placement(win: GShatterWindow): MonitorWorkspaceID {
        const fork = win.leaf?.parent;
        return fork ? [fork.monitor, fork.workspace] : this.workspace_id(win);
    }

    workspace_id(window: GShatterWindow | null = null): MonitorWorkspaceID {
        const id: MonitorWorkspaceID = window
            ? [window.monitor_id(), window.workspace_id()]
            : [this.ext.gnome_monitors.active_monitor(), this.ext.gnome_workspaces.active_workspace()];

        if (id[0] < 0) id[0] = monitorID(0);
        if (id[1] < 0) id[1] = 0;

        return id;
    }

    /** Stops listening to the windows, and drops the pending size requests */
    detach() {
        for (const win of this.windows.values()) {
            for (const signal of win.signals) win.meta.disconnect(signal);
            win.signals = [];
            win.tilable_signals = [];
        }

        for (const [_meta, tag] of this.size_requests) {
            GLib.source_remove(tag);
        }
        this.size_requests.clear();
    }
}
