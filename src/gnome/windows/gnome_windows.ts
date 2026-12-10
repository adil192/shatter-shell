import type GObject from 'gi://GObject';
import type Mtk from 'gi://Mtk';
import type Shell from 'gi://Shell';

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import type { Ext } from '../../extension.js';

import * as Events from '../../events.js';
import { GShatterWindow, window_tracker } from './g_shatter_window.js';

const { WindowEventType } = Events;
const display = global.display;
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
                this.ext.register(Events.window_event(win, WindowEventType.Size));
                this.size_requests.delete(win.meta);
                return GLib.SOURCE_REMOVE;
            });
            this.size_requests.set(win.meta, new_s);
        };

        this.connect_meta(win, 'workspace-changed', () => {
            this.ext.register(Events.window_event(win, WindowEventType.Workspace));
        });
        this.connect_meta(win, 'notify::main-monitor', () => {
            if (win.grab) return; // Don't try to move window when user is dragging it
            this.ext.register(Events.window_event(win, WindowEventType.Workspace));
        });

        this.connect_size_signal(win, 'size-changed', debounce_size_event);
        this.connect_size_signal(win, 'position-changed', debounce_size_event);

        this.connect_size_signal(win, 'notify::minimized', () => {
            this.ext.register(Events.window_event(win, WindowEventType.Minimize));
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

        // If destroyed window belonged to a stack, ensure that the next window
        // to be focused is also a window in the same stack
        if (this.ext.gnome_forest && stack !== null) {
            const prev = this.ext.focus_history.current;
            if (stack.tabbed && prev !== null) {
                const prev_window = this.windows.get(prev);
                if (prev_window) {
                    if (prev_window.stack !== stack) {
                        this.ext.focus_history.restart_from(stack.active.id);
                        GShatterWindow.of(stack.active).request_activate();
                    }
                }
            } else if (!stack.tabbed && prev !== null && this.windows.has(prev)) {
                // The stack dissolved, leaving just this window
                const remaining = stack.windows[0];
                if (remaining !== undefined && remaining.id !== win && remaining.id !== prev) {
                    this.ext.focus_history.restart_from(remaining.id);
                    GShatterWindow.of(remaining).request_activate();
                }
            }
        }

        this.forget_window(win);
    }

    forget_window(win: WindowId) {
        this.ext.movements.delete(win);
        this.ext.snapped.delete(win);
        this.windows.delete(win);
    }

    on_window_create(window: Meta.Window, actor: Meta.WindowActor, is_new_window: boolean) {
        const win = this.get_window(window);
        if (!win) return;

        if (is_new_window) {
            win.dont_animate_next_movement();
            actor.connect('first-frame', () => {
                if (!this.ext.movements.has(win.id)) win.maybe_animate_next_movement();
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
            this.ext.when_movements_empty(() => {
                const window = this.windows.get(window_id);
                if (window) this.ext.register_fn(() => window.request_activate(false));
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
}
