import type { Misc } from '@girs/gnome-shell';
import type GObject from 'gi://GObject';
import type Meta from 'gi://Meta';

import type { Signals } from '../../core/signals.js';
import type { Ext } from '../../ext.js';
import type { GShatterWindow } from '../windows/g_shatter_window.js';

import { workspaceID, type WorkspaceID } from '../../core/common/ids.js';

const wom = global.workspace_manager;

/** The workspaces, and mutter's signals about them */
export class GnomeWorkspaces {
    constructor(private readonly ext: Ext) {}

    active_workspace(): WorkspaceID {
        const id = wom.get_active_workspace_index();
        return workspaceID(id);
    }

    on_active_workspace_changed() {
        this.ext.gnome_events.register_fn(() => {
            this.ext.exit_modes();

            const activate_window = (window: GShatterWindow) => {
                this.ext.gnome_windows.on_focused(window);
                window.request_activate(true);
                this.ext.focus_history.restart_from(window.id);
            };

            const focused = this.ext.gnome_windows.get_focused_window();
            if (focused && focused.same_workspace()) {
                activate_window(focused);
                return;
            }

            // Activate the last-active window on workspace.
            const workspace_id = this.active_workspace();
            const active = this.ext.focus_history.last_on(workspace_id);
            if (active !== null) {
                const window = this.ext.gnome_windows.windows.get(active);
                if (window && window.workspace_id() == workspace_id && !window.meta.minimized) {
                    activate_window(window);
                    return;
                }
            }

            // If window was not found, activate the first window on workspace.
            const workspace = wom.get_workspace_by_index(workspace_id);
            if (workspace) {
                for (const win of workspace.list_windows()) {
                    const window = this.ext.gnome_windows.get_window(win);
                    if (window && !window.meta.minimized) {
                        activate_window(window);
                        return;
                    }
                }
            }
        });
    }

    on_workspace_added(_number: number) {
        this.ext.gnome_monitors.ignore_display_update = true;
    }

    on_workspace_removed(_number: number) {
        // Fix phantom apps in dash
        const to_delete = [];
        for (const [window_id, window] of this.ext.gnome_windows.windows) {
            if (window.actor_exists()) continue;

            if (this.ext.gnome_forest) {
                this.ext.gnome_forest.detach_window(window);
            } else {
                to_delete.push(window_id);
            }
        }

        for (const window_id of to_delete) this.ext.gnome_windows.forget_window(window_id);
    }

    /** Switch to a workspace by its index */
    switch_to_workspace(id: WorkspaceID) {
        this.workspace_by_id(id)?.activate(global.get_current_time());
    }

    /** Fetch a workspace by its index */
    workspace_by_id(id: WorkspaceID): Meta.Workspace | null {
        return wom.get_workspace_by_index(id);
    }

    /** Connects mutter's signals about workspaces */
    attach(signals: Signals<GObject.Object | Misc.signals.EventEmitter>) {
        signals.connect_with(wom, () =>
            wom.connect('active-workspace-changed', () => {
                this.on_active_workspace_changed();
            }),
        );

        signals.connect_with(wom, () =>
            wom.connect('workspace-removed', (_, number) => {
                this.on_workspace_removed(number);
            }),
        );

        signals.connect_with(wom, () =>
            wom.connect('workspace-added', (_, number) => {
                this.on_workspace_added(number);
            }),
        );

        // Bind show desktop and remove the active hint
        signals.connect_with(wom, () =>
            wom.connect('showing-desktop-changed', () => {
                this.ext.gnome_windows.hide_all_borders();
                this.ext.focus_history.clear();
            }),
        );
    }
}
