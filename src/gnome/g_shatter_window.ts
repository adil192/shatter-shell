import type { Entity } from '../ecs.js';
import type { Ext } from '../extension.js';

import * as Events from '../events.js';
import * as focus from '../focus.js';
import * as lib from '../lib.js';
import { Tags } from '../tags.js';
import * as utils from '../utils.js';
const { monitorID, workspaceID } = lib;

import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { ShatterWindow } from '../core/shatter_window.js';
import { Log } from '../log.js';
import { DEFAULT_HINT_COLOR } from '../settings.js';
import { GnomeVisibility } from './gnome_visibility.js';

const wom = global.workspace_manager;

export const window_tracker = Shell.WindowTracker.get_default();

/** Contains SourceID of a restack operation. Used to prevent multiple restacks. */
let SCHEDULED_RESTACK: number | null = null;

/** Contains SourceID of an active hint operation. */
let ACTIVE_HINT_SHOW_ID: number | null = null;

enum RESTACK_STATE {
    RAISED,
    WORKSPACE_CHANGED,
    NORMAL,
}

enum RESTACK_SPEED {
    RAISED = 430,
    WORKSPACE_CHANGED = 300,
    NORMAL = 200,
}

/**
 * The implementation of {@link ShatterWindow} for GNOME.
 * This is a wrapper around {@link Meta.Window}.
 */
export class GShatterWindow implements ShatterWindow {
    entity: Entity;
    meta: Meta.Window;
    ext: Ext;
    stack: number | null = null;
    known_workspace: WorkspaceID;
    grab: boolean = false;
    activate_after_move: boolean = false;
    ignore_detach: boolean = false;
    was_attached_to?: [Entity, boolean | number];
    destroying: boolean = false;

    // Awaiting reassignment after a display update
    reassignment: boolean = false;

    // True if this window is currently smart-gapped
    smart_gapped: boolean = false;

    border: St.Bin | null = new St.Bin({
        style_class: 'shatter-shell-active-hint shatter-shell-border-normal',
    });

    prev_rect: Mtk.Rectangle | null = null;

    readonly visibility: GnomeVisibility;

    window_app: Shell.App;

    private border_size = 0;

    constructor(entity: Entity, window: Meta.Window, window_app: Shell.App, ext: Ext) {
        this.window_app = window_app;

        this.entity = entity;
        this.meta = window;
        this.ext = ext;
        this.visibility = new GnomeVisibility(window);

        this.known_workspace = this.workspace_id();

        this.bind_window_events();
        this.bind_hint_events();

        if (this.border) global.window_group.add_child(this.border);

        this.hide_border();
        this.restack();
        this.update_border_layout();

        if (this.meta.get_compositor_private<Meta.WindowActor | null>()?.get_stage()) this.on_style_changed();
    }

    /** Activates a window, and moves the mouse pointer. */
    request_activate(move_mouse: boolean = true): void {
        // Quit if window is destroying/destroyed.
        if (!this.actor_exists()) return;

        // Quit if window has override-redirect set.
        if (this.meta.is_override_redirect()) return;

        const workspace = this.meta.get_workspace() as Meta.Workspace | null;
        workspace?.activate_with_focus(this.meta, global.get_current_time());

        move_mouse =
            move_mouse
            && Main.modalCount === 0
            && this.ext.settings.get_mouse_cursor_follows_active_window()
            && !pointer_already_on_window(this.meta)
            && pointer_in_work_area();
        if (move_mouse) {
            try {
                place_pointer_on(this.ext, this.meta);
            } catch (error) {
                Log.error(`failed to place pointer on window: ${error}`);
            }
        }
    }

    actor_exists(): boolean {
        return !this.destroying && this.meta.get_compositor_private<Meta.WindowActor | null>() !== null;
    }

    bind_window_events() {
        this.ext.window_signals
            .get_or(this.entity, () => [])
            .push(
                this.meta.connect('size-changed', () => this.window_changed()),
                this.meta.connect('position-changed', () => this.window_changed()),
                this.meta.connect('workspace-changed', () => this.workspace_changed()),
                this.meta.connect('raised', () => this.window_raised()),

                this.meta.connect('notify::resizeable', () => this.reconsider_tiling()),
                this.meta.connect('notify::skip-taskbar', () => this.reconsider_tiling()),
                this.meta.connect('notify::window-type', () => this.reconsider_tiling()),
                this.meta.connect('notify::wm-class', () => this.reconsider_tiling()),
            );
    }

    private bind_hint_events() {
        if (!this.border) return;

        const settings = this.ext.settings;
        const change_id = settings.ext.connect('changed', (_, key) => {
            if (this.border) {
                if (key === 'hint-color-rgba') {
                    this.update_hint_colors();
                }
            }
            return false;
        });

        this.border.connect('destroy', () => {
            settings.ext.disconnect(change_id);
        });
        this.border.connect('style-changed', () => {
            this.on_style_changed();
        });

        this.update_hint_colors();
    }

    /**
     * Adjust the colors for:
     * - border hint
     * - overlay
     */
    private update_hint_colors() {
        // TODO: Probably move overlay color/opacity to prefs.js in future.
        // For now, mimic the hint color with lower opacity.
        const overlay_alpha_uint8 = 77;

        const settings = this.ext.settings;
        const hint_color_rgba = settings.get_hint_color_rgba();
        let [valid, overlay_color] = Cogl.Color.from_string(hint_color_rgba);

        if (!valid || utils.is_dark(overlay_color)) {
            // too dark, use the blue overlay
            [, overlay_color] = Cogl.Color.from_string(DEFAULT_HINT_COLOR);
        }

        overlay_color.alpha = overlay_alpha_uint8;

        this.ext.overlay.set_style(`background: ${utils.fmtRgba(overlay_color)}`);

        this.update_border_style();
    }

    icon(size: number) {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion (Inferred manually from gnome-shell code)
        let icon = this.window_app.create_icon_texture(size) as St.Icon | null;

        if (!icon) {
            icon = new St.Icon({
                icon_name: 'applications-other',
                icon_size: size,
            });
        }

        return icon;
    }

    /** Gets the window's minimum size based on mutter hints and borders */
    minimum_size(): [number, number] {
        const [known, width, height] = this.meta.get_min_size();
        if (!known) return [0, 0];

        // Frame size is bigger because of borders/decorations
        const frame = this.meta.client_rect_to_frame_rect(Mtk.Rectangle.new(0, 0, width, height));
        return [frame.width, frame.height];
    }

    /** Whether the window is maximized horizontally or vertically (not necessarily both). */
    is_maximized(): boolean {
        return this.meta.maximized_horizontally || this.meta.maximized_vertically;
    }

    /** Window is maximized, 0 gapped, or smart gapped */
    private is_max_screen(): boolean {
        return this.is_maximized() || this.ext.settings.get_gap_inner() === 0 || this.smart_gapped;
    }

    is_single_max_screen(): boolean {
        const display = this.meta.get_display() as Meta.Display | null;

        if (display) {
            const monitor_count = display.get_n_monitors();
            return (this.is_maximized() || this.smart_gapped) && monitor_count == 1;
        }

        return false;
    }

    /** Whether the window has been "snapped" to the left or right. */
    is_snap_edge(): boolean {
        return this.meta.maximized_vertically && !this.meta.maximized_horizontally;
    }

    /**
     * Whether this window is tilable.
     *
     * The returned value is not expected to change often.
     * Temporary properties like minimized, maximized, and fullscreen are
     * not included here.
     */
    is_tilable(): boolean {
        if (this.ext.contains_tag(this.entity, Tags.ForceTile)) return true;
        if (this.ext.contains_tag(this.entity, Tags.Floating)) return false;

        // Quake-style terminals such as Tilix's quake mode.
        if (this.meta.get_role() === 'quake') return false;

        const [max_known, max_width, max_height] = this.meta.get_max_size();
        const [min_known, min_width, min_height] = this.meta.get_min_size();

        if (max_known && min_known) {
            const allows_resize = max_width > min_width && max_height > min_height;
            if (!allows_resize) return false;
        }

        if (min_known) {
            // Some windows have a very big minimum size, leaving insufficient space for neighbouring windows.
            // Exclude these oversized windows. Some examples are Steam and Winboat at certain scalings.
            const oversized_window_width = this.ext.settings.get_oversized_window_width();
            const oversized_window_height = this.ext.settings.get_oversized_window_height();
            const is_oversized =
                (oversized_window_width > 0 && min_width > oversized_window_width)
                || (oversized_window_height > 0 && min_height > oversized_window_height);
            if (is_oversized) return false;
        }

        let wm_class = this.meta.get_wm_class();
        if (wm_class !== null && !wm_class.trim().length) {
            wm_class = this.name();
        }

        return (
            // Only normal windows will be considered for tiling
            this.meta.window_type == Meta.WindowType.NORMAL
            && !this.meta.is_skip_taskbar()
            // Transient windows are most likely dialogs
            && !this.is_transient()
            // If a window lacks a class, it's probably a web browser dialog
            && wm_class !== null
            // Floating window exclusions from config
            && !this.ext.conf.window_shall_float(wm_class, this.title())
        );
    }

    is_transient(): boolean {
        return this.meta.get_transient_for() !== null;
    }

    move(rect: Mtk.Rectangle, on_complete?: () => void) {
        if (!this.same_workspace() && this.is_maximized()) {
            return;
        }

        const max_width = this.ext.settings.get_max_window_width();
        if (max_width > 0 && rect.width > max_width) {
            rect.x += (rect.width - max_width) / 2;
            rect.width = max_width;
        }

        const meta = this.meta;
        const actor = meta.get_compositor_private<Meta.WindowActor | null>();

        if (actor) {
            if (this.is_maximized()) {
                meta.unmaximize();
            }
            if (!this.shouldnt_animate_next_movement) this.visibility.stop_transitions();

            this.ext.register(Events.window_move(this.ext, this, rect));

            if (on_complete) this.ext.register_fn(on_complete);
            if (meta.appears_focused) {
                this.update_border_layout();
                this.ext.show_border_on_focused();
            } else {
                this.hide_border();
            }
        }
    }

    name(): string {
        return this.ext.names.get_or(this.entity, () => 'unknown');
    }

    private on_style_changed() {
        if (!this.border) return;
        this.border_size = this.border.get_theme_node().get_border_width(St.Side.TOP);
    }

    frame(): Mtk.Rectangle {
        return this.meta.get_frame_rect();
    }

    swap(other: GShatterWindow): void {
        const ar = this.frame().copy();
        const br = other.frame().copy();

        other.move(ar);
        this.move(br, () => place_pointer_on(this.ext, this.meta));
    }

    title(): string {
        const title = this.meta.get_title();
        return title ? title : this.name();
    }

    /**
     * Returns the index of the window's workspace.
     * In rare cases, this may be null and the active workspace index or 0 is used instead.
     */
    workspace_id(): WorkspaceID {
        const workspace = this.meta.get_workspace() as Meta.Workspace | null;
        const id = workspace?.index() ?? wom.get_active_workspace_index() ?? 0;
        return workspaceID(id);
    }

    monitor_id(): MonitorID {
        const id = this.meta.get_monitor();
        return monitorID(id);
    }

    show_border() {
        if (!this.border) return;

        this.restack();
        this.update_border_style();
        if (this.ext.settings.get_active_hint()) {
            const border = this.border;

            const permitted = () => {
                return (
                    this.actor_exists()
                    && this.ext.get_focused_window() == this
                    && !this.meta.is_fullscreen()
                    && (!this.is_single_max_screen() || this.is_snap_edge())
                    && !this.meta.minimized
                );
            };

            if (permitted()) {
                if (this.meta.appears_focused) {
                    border.show();

                    // Focus will be re-applied to fix windows moving across workspaces
                    let applications = 0;

                    // Ensure that the border is shown
                    if (ACTIVE_HINT_SHOW_ID !== null) GLib.source_remove(ACTIVE_HINT_SHOW_ID);
                    ACTIVE_HINT_SHOW_ID = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
                        if ((applications > 4 && !this.same_workspace()) || !permitted()) {
                            ACTIVE_HINT_SHOW_ID = null;
                            return GLib.SOURCE_REMOVE;
                        }

                        applications += 1;
                        border.show();
                        return GLib.SOURCE_CONTINUE;
                    });
                }
            }
        }
    }

    same_workspace() {
        const workspace = this.meta.get_workspace() as Meta.Workspace | null;
        if (workspace) {
            const workspace_id = workspace.index();
            return workspace_id === global.workspace_manager.get_active_workspace_index();
        }
        return false;
    }

    same_monitor() {
        return this.monitor_id() === global.display.get_current_monitor();
    }

    /**
     * Sort the window group/always top group with each window border
     * @param updateState NORMAL, RAISED, WORKSPACE_CHANGED
     */
    restack(updateState: RESTACK_STATE = RESTACK_STATE.NORMAL) {
        this.update_border_layout();
        if (this.meta.is_fullscreen() || (this.is_single_max_screen() && !this.is_snap_edge()) || this.meta.minimized) {
            this.hide_border();
        }

        let restackSpeed = RESTACK_SPEED.NORMAL;

        switch (updateState) {
            case RESTACK_STATE.NORMAL:
                restackSpeed = RESTACK_SPEED.NORMAL;
                break;
            case RESTACK_STATE.RAISED:
                restackSpeed = RESTACK_SPEED.RAISED;
                break;
            case RESTACK_STATE.WORKSPACE_CHANGED:
                restackSpeed = RESTACK_SPEED.WORKSPACE_CHANGED;
                break;
        }

        let restacks = 0;

        const action = () => {
            const count = restacks;
            restacks += 1;

            if (!this.actor_exists() && count === 0) return true;

            if (count === 3) {
                if (SCHEDULED_RESTACK !== null) GLib.source_remove(SCHEDULED_RESTACK);
                SCHEDULED_RESTACK = null;
            }

            const border = this.border;
            const actor = this.meta.get_compositor_private<Meta.WindowActor | null>();
            const win_group = global.window_group;

            if (actor && border) {
                this.update_border_layout();
                // move the border above the window group first
                win_group.set_child_above_sibling(border, null);

                if (this.always_top_windows.length > 0) {
                    // honor the always-top windows
                    for (const above_actor of this.always_top_windows) {
                        if (actor != above_actor) {
                            if (border.get_parent() === above_actor.get_parent()) {
                                win_group.set_child_below_sibling(border, above_actor);
                            }
                        }
                    }

                    // Move the border above the current window actor
                    if (border.get_parent() === actor.get_parent()) {
                        win_group.set_child_above_sibling(border, actor);
                    }
                }

                // Honor transient windows
                for (const window of this.ext.windows.values()) {
                    const parent = window.meta.get_transient_for();
                    const window_actor = window.meta.get_compositor_private<Meta.WindowActor | null>();
                    if (!parent || !window_actor) continue;
                    const parent_actor = parent.get_compositor_private<Meta.WindowActor | null>();
                    if (!parent_actor && parent_actor !== actor) continue;
                    win_group.set_child_below_sibling(border, window_actor);
                }
            }

            return true;
        };

        if (SCHEDULED_RESTACK !== null) GLib.source_remove(SCHEDULED_RESTACK);
        SCHEDULED_RESTACK = GLib.timeout_add(GLib.PRIORITY_LOW, restackSpeed, action);
    }

    get always_top_windows(): Meta.WindowActor[] {
        const above_windows: Meta.WindowActor[] = [];

        for (const actor of global.get_window_actors()) {
            const window = actor.get_meta_window();
            if (window && window.is_above()) above_windows.push(actor);
        }

        return above_windows;
    }

    hide_border() {
        const b = this.border;
        if (b) b.hide();
    }

    update_border_layout() {
        let { x, y, width, height } = this.meta.get_frame_rect();

        const border = this.border;
        if (border) {
            const borderSize = this.is_max_screen() || this.is_snap_edge() ? 0 : this.border_size;

            const stack_number = this.stack;
            let dimensions: [number, number, number, number] | null = null;

            if (stack_number !== null) {
                const stack = this.ext.gnome_forest?.forest.stacks.get(stack_number);
                if (stack) {
                    let stack_tab_height = stack.tab_height;

                    if (borderSize === 0 || this.grab) {
                        // not in max screen state
                        stack_tab_height = 0;
                    }

                    dimensions = [
                        x - borderSize,
                        y - stack_tab_height - borderSize,
                        width + 2 * borderSize,
                        height + stack_tab_height + 2 * borderSize,
                    ];
                }
            } else {
                dimensions = [x - borderSize, y - borderSize, width + 2 * borderSize, height + 2 * borderSize];
            }

            if (dimensions) {
                [x, y, width, height] = dimensions;

                const workspace = this.meta.get_workspace() as Meta.Workspace | null;
                if (workspace == null) return;

                const screen = workspace.get_work_area_for_monitor(this.monitor_id());
                width = Math.min(width, screen.x + screen.width);
                height = Math.min(height, screen.y + screen.height);

                border.set_position(x, y);
                border.set_size(width, height);
            }
        }
    }

    update_border_style() {
        const { settings } = this.ext;
        const hint_color_rgba = settings.get_hint_color_rgba();
        const radius_value = settings.get_active_hint_border_radius();
        if (this.border) {
            this.border.set_style(`border-color: ${hint_color_rgba}; border-radius: ${radius_value}px;`);
        }
    }

    was_tilable: boolean = false;
    reconsider_tiling(update_auto_tiler: boolean = true) {
        const is_tilable = this.is_tilable();
        if (this.was_tilable == is_tilable) return;
        this.was_tilable = is_tilable;

        if (is_tilable) {
            this.ext.connect_tilable_window_signals(this);
            if (!this.meta.minimized) {
                if (update_auto_tiler) this.ext.gnome_forest?.auto_tile(this, this.ext.init);
            }
        } else {
            this.ext.disconnect_tilable_window_signals(this);
            if (this.is_maximized() || this.meta.is_fullscreen()) {
                // Retain tiled position for when the window is unmaximized.
            } else {
                // Untile window
                if (update_auto_tiler) this.ext.gnome_forest?.detach_window(this.entity);
            }
        }
    }

    private window_changed() {
        this.update_border_layout();
        this.ext.show_border_on_focused();
    }

    private window_raised() {
        this.restack(RESTACK_STATE.RAISED);
        this.ext.show_border_on_focused();
    }

    private workspace_changed() {
        this.restack(RESTACK_STATE.WORKSPACE_CHANGED);
    }

    /** See {@link shouldnt_animate_next_movement} */
    #shouldnt_animate_next_movement: boolean = false;

    /**
     * Some window animations are already handled by GNOME,
     * such as fullscreening or opening a new window.
     * Don't animate them ourselves.
     */
    get shouldnt_animate_next_movement() {
        return this.#shouldnt_animate_next_movement;
    }

    /**
     * Sets {@link shouldnt_animate_next_movement} to true.
     *
     * See also {@link maybe_animate_next_movement}.
     */
    dont_animate_next_movement() {
        this.#shouldnt_animate_next_movement = true;
        this.#clear_animate_delay({});
    }

    /**
     * Sets {@link shouldnt_animate_next_movement} to false
     * (after a short delay)
     * if it is not fullscreen/maximized.
     *
     * See also {@link dont_animate_next_movement}.
     */
    maybe_animate_next_movement() {
        const inhibit = this.meta.fullscreen || this.is_maximized();
        if (this.#shouldnt_animate_next_movement === inhibit) {
            // No-op
            return;
        }
        if (inhibit) {
            // No delay in disabling animations
            this.#shouldnt_animate_next_movement = inhibit;
            this.#clear_animate_delay({});
            return;
        }

        // Uninhibit after a delay...

        // Clear an existing timeout before starting a new one
        this.#clear_animate_delay({});

        this.#animate_delay_timeout = GLib.timeout_add(GLib.PRIORITY_LOW, 500, () => {
            // Recheck in case the window changed
            const inhibit = this.meta.fullscreen || this.is_maximized();
            this.#shouldnt_animate_next_movement = inhibit;
            this.#clear_animate_delay({ remove_timeout: false });
            return GLib.SOURCE_REMOVE;
        });
        this.ext.timeouts.add(this.#animate_delay_timeout);

        const actor = this.meta.get_compositor_private<Meta.WindowActor | null>();
        if (actor) {
            // Cancel timeout if actor gets destroyed before it fires
            this.#animate_delay_on_destroy = this.ext.signals.connect_with(actor, () =>
                actor.connect('destroy', () => {
                    this.ext.signals.forget_source(actor);
                    this.#clear_animate_delay({ disconnct_destroy_signal: false });
                }),
            );
        }
    }

    #animate_delay_timeout: number | undefined;
    #animate_delay_on_destroy: number | undefined;
    /** Cancels the timeout and removes records of the signal and source. */
    #clear_animate_delay({
        remove_timeout = true,
        disconnct_destroy_signal = true,
    }: {
        /** Whether to call GLib.source_remove. Set this to false if calling from the timeout callback itself. */
        remove_timeout?: boolean;
        /** Whether to disconnect the 'destroy' signal. Set this to false if calling from the destroy signal itself. */
        disconnct_destroy_signal?: boolean;
    }) {
        if (this.#animate_delay_timeout) {
            if (remove_timeout) GLib.source_remove(this.#animate_delay_timeout);
            this.ext.timeouts.delete(this.#animate_delay_timeout);
            this.#animate_delay_timeout = undefined;
        }

        if (this.#animate_delay_on_destroy) {
            if (disconnct_destroy_signal) {
                const actor = this.meta.get_compositor_private<Meta.WindowActor | null>();
                if (actor) {
                    this.ext.signals.disconnect(actor, this.#animate_delay_on_destroy);
                }
            }
            this.#animate_delay_on_destroy = undefined;
        }
    }
}

function pointer_in_work_area(): boolean {
    const cursor = lib.cursor_rect();
    const indice = global.display.get_current_monitor();
    const mon = global.display.get_workspace_manager().get_active_workspace().get_work_area_for_monitor(indice);
    return cursor.overlap(mon);
}

function place_pointer_on(ext: Ext, win: Meta.Window) {
    const rect = win.get_frame_rect();
    let x = rect.x;
    let y = rect.y;

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const keys = Object.keys(focus.FocusPosition) as (keyof typeof focus.FocusPosition)[];
    const key = keys[ext.settings.get_mouse_cursor_focus_location()]!;
    const pointer_position_ = focus.FocusPosition[key];

    switch (pointer_position_) {
        case focus.FocusPosition.TopLeft:
            x += 8;
            y += 8;
            break;
        case focus.FocusPosition.BottomLeft:
            x += 8;
            y += rect.height - 16;
            break;
        case focus.FocusPosition.TopRight:
            x += rect.width - 16;
            y += 8;
            break;
        case focus.FocusPosition.BottomRight:
            x += rect.width - 16;
            y += rect.height - 16;
            break;
        case focus.FocusPosition.Center:
            x += rect.width / 2 + 8;
            y += rect.height / 2 + 8;
            break;
        default:
            x += 8;
            y += 8;
    }

    global.stage.get_context().get_backend().get_default_seat().warp_pointer(x, y);
}

function pointer_already_on_window(meta: Meta.Window): boolean {
    const cursor = lib.cursor_rect();

    return cursor.overlap(meta.get_frame_rect());
}
