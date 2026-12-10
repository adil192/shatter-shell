import type { Misc } from '@girs/gnome-shell';
import type GObject from 'gi://GObject';

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import type { EdgeSide } from '../../core/movement.js';
import type { Signals } from '../../core/signals.js';
import type { Grab, Target } from '../../core/windows/grab.js';
import type { Ext } from '../../ext.js';
import type { GnomeForest } from '../tree/gnome_forest.js';

import * as geom from '../../core/geom.js';
import { Movement, movement_is_valid } from '../../core/movement.js';
import { DropAction, GrabKind } from '../../core/windows/grab.js';
import * as lib from '../common/lib.js';
import { Log } from '../common/log.js';
import { GnomeDrop } from '../tree/gnome_drop.js';
import { TAB_HEIGHT_UNSCALED } from '../tree/tab_button.js';
import { GShatterWindow } from './g_shatter_window.js';

const { overview } = Main;

export class GnomeGrab {
    private preview_timer: SignalID | null = null;

    /** The window whose size signals the grab blocked */
    private blocked: GShatterWindow | null = null;

    private readonly gnome_drop: GnomeDrop;

    constructor(
        private readonly ext: Ext,
        private readonly grab: Grab,
    ) {
        this.gnome_drop = new GnomeDrop(ext);
    }

    attach(signals: Signals<GObject.Object | Misc.signals.EventEmitter>) {
        const { ext } = this;
        const display = global.display;

        signals.connect_with(display, () =>
            display.connect('grab-op-begin', (_display, win, op) => {
                this.started(win, op);
            }),
        );

        signals.connect_with(display, () =>
            display.connect('grab-op-end', (_display, win, op) => {
                ext.gnome_events.register_fn(() => this.ended(win, op));
            }),
        );

        signals.connect_with(overview, () =>
            overview.connect('window-drag-begin', (_, win) => {
                this.started(win);
            }),
        );

        signals.connect_with(overview, () =>
            overview.connect('window-drag-end', (_, win) => {
                ext.gnome_events.register_fn(() => this.ended(win));
            }),
        );

        signals.connect_with(overview, () =>
            overview.connect('window-drag-cancelled', () => {
                this.cancel();
            }),
        );
    }

    cancel() {
        const { ext } = this;

        if (this.preview_timer !== null) {
            ext.overlay.visible = false;
            GLib.source_remove(this.preview_timer);
            this.preview_timer = null;
        }

        if (this.blocked !== null) {
            ext.gnome_windows.size_signals_unblock(this.blocked);
            this.blocked.grab = false;
            this.blocked = null;
        }

        this.grab.cancel();
    }

    private ended(meta: Meta.Window, op?: number) {
        const { ext } = this;
        const win = ext.gnome_windows.get_window(meta);

        if (win !== null) {
            win.grab = false;
        }

        if (null === win || !win.is_tilable()) {
            this.cancel();
            return;
        }

        this.drop(win, op);
        this.cancel();
    }

    private drop(win: GShatterWindow, op?: number) {
        const { ext } = this;
        const at = ext.gnome_forest;
        const kind = kind_of(op);

        ext.gnome_windows.size_signals_unblock(win);

        if (win.meta.minimized) {
            ext.gnome_windows.on_minimize(win);
            return;
        }

        if (win.is_maximized()) {
            return;
        }

        const overview_drop = at !== null && kind === GrabKind.OverviewDrag;
        if (!overview_drop && !this.grab.holds(win)) {
            Log.error(`grabbed window is not the same as the one that was dropped`);
            return;
        }

        if (at === null) {
            if (ext.settings.get_snap_to_grid()) ext.gnome_tiling_mode.snap(win);
            return;
        }

        switch (kind) {
            case GrabKind.OverviewDrag:
                this.overview_drag(win, at);
                break;
            case GrabKind.MouseMove:
            case GrabKind.KeyboardMove:
                this.move(win, at);
                break;
            case GrabKind.Resize: {
                const movement = this.grab.resized(win);
                if (movement !== Movement.NONE) this.resize(win, movement);
                break;
            }
        }
    }

    private overview_drag(win: GShatterWindow, at: GnomeForest) {
        const rect = win.meta.get_work_area_for_monitor(this.ext.gnome_windows.placement(win)[0]);
        if (rect.contains_rect(lib.cursor_rect())) {
            at.reflow(win);
        } else {
            this.gnome_drop.on_drop(at, win, true);
        }
    }

    private move(win: GShatterWindow, at: GnomeForest) {
        const { ext } = this;

        const mon_drop = ext.gnome_windows.placement(win)[0] !== win.monitor_id();

        const cursor = lib.cursor_rect();
        switch (this.grab.dropped(win, [cursor.x, cursor.y], win.leaf !== null)) {
            case DropAction.None:
                break;
            case DropAction.Reflow:
                at.reflow(win);
                break;
            case DropAction.Place:
                this.gnome_drop.on_drop(at, win, mon_drop);
                break;
        }
    }

    private resize(win: GShatterWindow, movement: Movement) {
        const { ext } = this;
        const at = ext.gnome_forest;
        if (!at) return;

        const fork = win.leaf?.parent ?? null;
        if (!fork) {
            Log.error(`no fork found`);
            return;
        }

        const forest = at.forest;

        const crect = win.frame();
        if (win.stack != null) {
            const tab_dimension = ext.sizes.scale * TAB_HEIGHT_UNSCALED;
            crect.height += tab_dimension;
            crect.y -= tab_dimension;
        }

        const tree = forest.find_tree(ext.gnome_windows.workspace_id());
        if (tree) {
            geom.clamp(crect, tree.root.area);
        }

        const neighbour_rect = (side: EdgeSide) =>
            ext.gnome_focus.focus_selector.toward(ext, side, win)?.frame() ?? null;
        if (movement_is_valid(movement, win.frame(), neighbour_rect)) {
            ext.gnome_layout.resize(fork, win.id, movement, crect);
            ext.gnome_layout.arrange();
        } else {
            ext.gnome_layout.tile(fork, fork.area);
        }
    }

    private started(meta: Meta.Window | null, op?: number) {
        if (!meta) return;

        const { ext } = this;
        const win = ext.gnome_windows.get_window(meta);
        if (!win) return;

        win.grab = true;
        if (!win.is_tilable()) return;

        this.cancel();

        const preview = this.grab.start(win, kind_of(op), overview.visible);

        ext.gnome_windows.size_signals_block(win);
        this.blocked = win;

        if (!preview) return;

        const workspace = ext.gnome_workspaces.active_workspace();
        this.preview_timer = GLib.timeout_add(GLib.PRIORITY_LOW, 200, () => this.preview(win, workspace));
    }

    private preview(win: GShatterWindow, workspace: WorkspaceID): boolean {
        const { ext } = this;
        ext.overlay.visible = false;

        const at = ext.gnome_forest;
        if (!at || !this.grab.holds(win)) {
            this.preview_timer = null;
            return GLib.SOURCE_REMOVE;
        }

        const [cursor, monitor] = ext.gnome_monitors.cursor_status();

        let attach_to: GShatterWindow | null = null;
        for (const found of ext.gnome_windows.windows_at_pointer(cursor, monitor, workspace)) {
            if (found !== win && found.leaf !== null) {
                attach_to = found;
                break;
            }
        }

        const fork = at.get_parent_fork(win);
        if (!fork) return GLib.SOURCE_CONTINUE;

        if (attach_to === null) {
            const left = fork.left.lone_window();
            const right = fork.right?.lone_window() ?? null;
            if (left && right) {
                attach_to = GShatterWindow.of(left.id === win.id ? right : left);
            }
        }

        const empty_area =
            at.largest_on_workspace(monitor, workspace) === null
                ? ext.sizes.outer_area(ext.gnome_monitors.monitor_work_area(monitor))
                : null;

        const target: Target | null = attach_to && {
            frame: attach_to.meta.get_frame_rect(),
            sibling: at.windows_are_siblings(win, attach_to) !== null,
            fork_area: fork.area,
            dragged_from_stack: win.stack !== null,
        };

        const area = this.grab.overlay_for(
            [cursor.x, cursor.y],
            empty_area,
            target,
            ext.settings.get_stacking_with_mouse(),
        );

        if (area) {
            ext.set_overlay(area);
            ext.overlay.visible = true;
        }

        return GLib.SOURCE_CONTINUE;
    }
}

function kind_of(op: number | undefined): GrabKind {
    if (op === undefined) return GrabKind.OverviewDrag;
    if (lib.is_resize_op(op)) return GrabKind.Resize;
    return lib.is_keyboard_op(op) ? GrabKind.KeyboardMove : GrabKind.MouseMove;
}
