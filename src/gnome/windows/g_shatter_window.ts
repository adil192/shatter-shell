import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import type { Fork } from '../../core/tree/fork.js';
import type { Leaf } from '../../core/tree/leaf.js';
import type { Ext } from '../../extension.js';

import { FocusPosition } from '../../core/focus_position.js';
import * as geom from '../../core/geom.js';
import { monitorID, workspaceID } from '../../core/ids.js';
import { ShatterWindow } from '../../core/windows/shatter_window.js';
import * as Events from '../../events.js';
import * as lib from '../../lib.js';
import { Log } from '../../log.js';
import { DEFAULT_HINT_COLOR } from '../../settings.js';
import * as utils from '../../utils.js';
import { TAB_HEIGHT_UNSCALED } from '../tree/tab_button.js';
import { GVisibility } from './g_visibility.js';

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

export type GShatterWindowJson = {
    id: WindowID;
    grab: boolean;
    activate_after_move: boolean;
    ignore_detach: boolean;
    /** The saved id of the fork it was minimized from, and its side or a window of its stack */
    was_attached_to: [number, boolean | WindowID] | undefined;
    smart_gapped: boolean;
    floating: boolean;
    force_tile: boolean;
    blocked: boolean;
    prev_rect?: geom.MtkRectangleJson;
};

/**
 * The implementation of {@link ShatterWindow} for GNOME.
 * This is a wrapper around {@link Meta.Window}.
 */
export class GShatterWindow implements ShatterWindow {
    id: WindowID;

    private readonly name_: string;

    window_signals: Array<SignalID> = [];
    tiling_signals: Array<SignalID> = [];
    meta: Meta.Window;
    ext: Ext;
    leaf: Leaf | null = null;
    grab: boolean = false;

    floating: boolean = false;

    force_tile: boolean = false;

    blocked: boolean = false;
    activate_after_move: boolean = false;
    ignore_detach: boolean = false;
    was_attached_to?: [Fork, boolean | Leaf];
    destroying: boolean = false;

    // True if this window is currently smart-gapped
    smart_gapped: boolean = false;

    border: St.Bin | null;

    prev_rect: Mtk.Rectangle | null = null;

    readonly visibility: GVisibility;

    window_app: Shell.App;

    private border_size = 0;

    get stack(): Leaf | null {
        return this.leaf?.tabbed ? this.leaf : null;
    }

    /** Throws unless `window` is a GShatterWindow */
    static of(window: ShatterWindow): GShatterWindow {
        if (window instanceof GShatterWindow) return window;
        throw new Error(`window ${window.id} is not a GShatterWindow`);
    }

    constructor(window_id: WindowID, window: Meta.Window, window_app: Shell.App, ext: Ext) {
        this.id = window_id;
        this.meta = window;
        this.window_app = window_app;
        this.name_ = window_app.get_name().replace(/&/g, '&amp;');
        this.ext = ext;
        this.visibility = new GVisibility(window);

        const actor = this.meta.get_compositor_private<Meta.WindowActor | null>();

        if (actor) {
            this.border = new St.Bin({
                style_class: 'shatter-shell-active-hint shatter-shell-border-normal',
            });
            actor.add_child(this.border);
        } else {
            this.border = null;
        }

        this.bind_window_events();
        this.bind_hint_events();

        this.hide_border();
        this.restack();
        this.update_border_rect();

        if (actor?.get_stage()) this.on_style_changed();

        // Block animations for a short delay while the extension is first enabling
        this.dont_animate_next_movement();
        this.maybe_animate_next_movement();
    }

    toJson(): GShatterWindowJson {
        return {
            id: this.id,
            grab: this.grab,
            activate_after_move: this.activate_after_move,
            ignore_detach: this.ignore_detach,
            was_attached_to: this.saved_attachment(),
            smart_gapped: this.smart_gapped,
            floating: this.floating,
            force_tile: this.force_tile,
            blocked: this.blocked,
            prev_rect: this.prev_rect ? geom.rectToJson(this.prev_rect) : undefined,
        };
    }

    private saved_attachment(): [number, boolean | WindowID] | undefined {
        if (!this.was_attached_to) return undefined;
        const [fork, at] = this.was_attached_to;
        return [fork.id, typeof at === 'boolean' ? at : at.active.id];
    }

    static fromJson(ext: Ext, json: GShatterWindowJson, meta: Meta.Window): GShatterWindow {
        const win = new GShatterWindow(json.id, meta, Shell.WindowTracker.get_default().get_window_app(meta), ext);
        win.grab = json.grab;
        win.activate_after_move = json.activate_after_move;
        win.ignore_detach = json.ignore_detach;
        win.smart_gapped = json.smart_gapped;
        win.floating = json.floating;
        win.force_tile = json.force_tile;
        win.blocked = json.blocked;
        if (json.prev_rect) win.prev_rect = geom.rectFromJson(json.prev_rect);
        return win;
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
        this.window_signals.push(
            this.meta.connect('size-changed', () => this.window_resized()),
            this.meta.connect('workspace-changed', () => this.workspace_changed()),
            this.meta.connect('raised', () => this.window_raised()),

            this.meta.connect('notify::resizeable', () => this.reconsider_tiling()),
            this.meta.connect('notify::skip-taskbar', () => this.reconsider_tiling()),
            this.meta.connect('notify::window-type', () => this.reconsider_tiling()),
            this.meta.connect('notify::wm-class', () => this.reconsider_tiling()),
        );
    }

    disconnect_signals() {
        for (const signal of this.window_signals) this.meta.disconnect(signal);
        for (const signal of this.tiling_signals) this.meta.disconnect(signal);
        this.window_signals = [];
        this.tiling_signals = [];
    }

    private bind_hint_events() {
        if (!this.border) return;

        const settings = this.ext.settings;
        const changed_hint_color = settings.ext.connect('changed::hint-color-rgba', () => this.update_hint_colors());

        this.border.connect('destroy', () => {
            settings.ext.disconnect(changed_hint_color);
            this.border = null;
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
        if (this.force_tile) return true;
        if (this.floating) return false;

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
            const { ext } = this;
            // Tiling mode's overlay stays on its window when the tree moves it
            const follow_overlay = ext.gnome_tiling_mode.window === this.id;

            ext.size_signals_block(this);
            if (this.is_maximized()) {
                meta.unmaximize();
            }
            if (!this.shouldnt_animate_next_movement) this.visibility.stop_transitions();

            ext.register(Events.window_move(ext, this, rect));

            ext.register_fn(() => {
                on_complete?.();
                if (follow_overlay) ext.set_overlay(this.frame());
                ext.size_signals_unblock(this);
            });
            if (meta.appears_focused) {
                this.update_border_rect();
                this.ext.show_border_on_focused();
            } else {
                this.hide_border();
            }
        }
    }

    change_workspace(workspace: WorkspaceID) {
        this.ext.size_signals_block(this);
        this.meta.change_workspace_by_index(workspace, true);
        this.ext.size_signals_unblock(this);
    }

    name(): string {
        return this.name_;
    }

    private on_style_changed() {
        if (!this.border) return;
        this.border_size = this.border.get_theme_node().get_border_width(St.Side.TOP);
    }

    has_focus(): boolean {
        return this.meta.has_focus();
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
        if (!this.ext.settings.get_active_hint()) return;

        const permitted = () => {
            return (
                !this.destroying
                && this.actor_exists()
                && this.ext.get_focused_window() == this
                && !this.meta.is_fullscreen()
                && (!this.is_single_max_screen() || this.is_snap_edge())
                && !this.meta.minimized
            );
        };

        if (!permitted()) return;
        if (!this.meta.appears_focused) return;
        this.border.show();

        // Focus will be re-applied to fix windows moving across workspaces
        let attempts = 0;

        // Ensure that the border is shown
        if (ACTIVE_HINT_SHOW_ID !== null) GLib.source_remove(ACTIVE_HINT_SHOW_ID);
        ACTIVE_HINT_SHOW_ID = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            if ((attempts > 4 && !this.same_workspace()) || !permitted() || this.border === null) {
                ACTIVE_HINT_SHOW_ID = null;
                return GLib.SOURCE_REMOVE;
            }

            attempts += 1;
            this.border.show();
            return GLib.SOURCE_CONTINUE;
        });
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
        this.update_border_rect();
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

        if (SCHEDULED_RESTACK !== null) GLib.source_remove(SCHEDULED_RESTACK);
        SCHEDULED_RESTACK = GLib.timeout_add(GLib.PRIORITY_LOW, restackSpeed, () => {
            const count = restacks;
            restacks += 1;

            if (count === 0 && !this.actor_exists()) return GLib.SOURCE_CONTINUE;

            const border = this.border;
            const actor = this.meta.get_compositor_private<Meta.WindowActor | null>();

            if (actor && border) {
                this.update_border_rect();

                // Raise border above the actual window surface
                actor.set_child_above_sibling(border, null);
            }

            if (count >= 3) {
                SCHEDULED_RESTACK = null;
                return GLib.SOURCE_REMOVE;
            } else {
                return GLib.SOURCE_CONTINUE;
            }
        });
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
        this.border?.hide();
    }

    destroy_border() {
        this.border?.destroy();
        this.border = null;
    }

    private update_border_rect() {
        if (!this.border) return;

        const frame = this.meta.get_frame_rect();
        const buffer = this.meta.get_buffer_rect();

        const border_rect = Mtk.Rectangle.new(frame.x - buffer.x, frame.y - buffer.y, frame.width, frame.height);

        // Expand by border_size
        const inset = this.is_max_screen() || this.is_snap_edge();
        if (!inset) {
            border_rect.x -= this.border_size;
            border_rect.y -= this.border_size;
            border_rect.width += this.border_size * 2;
            border_rect.height += this.border_size * 2;
        }

        // Expand to enclose tab bar
        const expand_for_tabs = !inset && !this.grab;
        if (this.stack !== null && this.ext.gnome_forest && expand_for_tabs) {
            const tab_height = TAB_HEIGHT_UNSCALED * this.ext.sizes.scale;
            border_rect.y -= tab_height;
            border_rect.height += tab_height;
        }

        this.border.set_position(border_rect.x, border_rect.y);
        this.border.set_size(border_rect.width, border_rect.height);
    }

    update_border_style() {
        const { settings } = this.ext;
        const hint_color_rgba = settings.get_hint_color_rgba();
        const is_gtk = this.meta.gtk_application_id !== null;
        const radius_value = is_gtk
            ? settings.get_active_hint_border_radius_gtk()
            : settings.get_active_hint_border_radius_non_gtk();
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
                if (update_auto_tiler) this.ext.gnome_forest?.detach_window(this);
            }
        }
    }

    private window_resized() {
        this.update_border_rect();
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

    static remove_timeouts() {
        if (SCHEDULED_RESTACK !== null) GLib.source_remove(SCHEDULED_RESTACK);
        SCHEDULED_RESTACK = null;
        if (ACTIVE_HINT_SHOW_ID !== null) GLib.source_remove(ACTIVE_HINT_SHOW_ID);
        ACTIVE_HINT_SHOW_ID = null;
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
    const keys = Object.keys(FocusPosition) as (keyof typeof FocusPosition)[];
    const key = keys[ext.settings.get_mouse_cursor_focus_location()]!;
    const pointer_position_ = FocusPosition[key];

    switch (pointer_position_) {
        case FocusPosition.TopLeft:
            x += 8;
            y += 8;
            break;
        case FocusPosition.BottomLeft:
            x += 8;
            y += rect.height - 16;
            break;
        case FocusPosition.TopRight:
            x += rect.width - 16;
            y += 8;
            break;
        case FocusPosition.BottomRight:
            x += rect.width - 16;
            y += rect.height - 16;
            break;
        case FocusPosition.Center:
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
