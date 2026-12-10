import type Meta from 'gi://Meta';

import type { Ext } from '../ext.js';
import type { ExtensionSettings } from './settings/settings.js';

import { Forest } from '../core/tree/forest.js';
import { Log } from './common/log.js';
import { MutterWorkspaces } from './desktop/mutter_workspaces.js';
import { GnomeForest } from './tree/gnome_forest.js';

/** Switches auto-tiling on and off, keeping the setting and GNOME's edge tiling in step */
export class GnomeAutoTiling {
    constructor(
        private readonly settings: ExtensionSettings,
        private readonly ext: Ext,
    ) {}

    /** An auto-tiler over a new, empty forest */
    private create(): GnomeForest {
        return new GnomeForest(this.ext, this.forest());
    }

    /** A new, empty forest */
    forest(): Forest {
        const { ext } = this;
        return new Forest(
            new MutterWorkspaces(),
            ext.sizes,
            { has_focus: window => ext.gnome_windows.windows.get(window)?.meta.has_focus() ?? false },
            message => Log.warn(message),
        );
    }

    /** Re-initializes auto-tiling after restoring from a saved state. */
    restore() {
        const { ext, settings } = this;
        if (settings.get_tile_by_default()) {
            if (ext.gnome_forest) {
                settings.set_edge_tiling(false);
            } else {
                this.on();
            }
        } else {
            if (ext.gnome_forest) {
                this.off();
            }
        }
    }

    /** Switches auto-tiling off if it's on, and on if it's off */
    toggle() {
        if (this.settings.get_tile_by_default()) {
            this.off();
        } else {
            this.on();
        }
    }

    /**
     * Switches auto-tiling off and re-enables GNOME's edge tiling.
     *
     * @param persist - Whether to set tile-by-default in settings
     */
    off({ persist }: { persist: boolean } = { persist: true }) {
        const { ext, settings } = this;

        settings.set_edge_tiling(true);

        if (ext.gnome_forest) {
            ext.gnome_forest.destroy();
            ext.gnome_forest = null;
        }

        if (persist) settings.set_tile_by_default(false);

        if (settings.get_active_hint()) {
            ext.gnome_windows.show_border_on_focused();
        }
    }

    /** Switches auto-tiling on and tiles the open windows */
    on() {
        const { ext, settings } = this;
        settings.set_edge_tiling(false);

        const original_workspace = ext.gnome_workspaces.active_workspace();

        const gnome_forest = this.create();
        ext.gnome_forest = gnome_forest;

        settings.set_tile_by_default(true);

        for (const window of ext.gnome_windows.windows.values()) {
            if (!window.is_tilable()) continue;
            if (!window.meta.get_compositor_private<Meta.WindowActor | null>()) continue;
            if (window.meta.minimized) continue;

            gnome_forest.auto_tile(window, true);
        }

        ext.gnome_events.register_fn(() => ext.gnome_workspaces.switch_to_workspace(original_workspace));
    }
}
