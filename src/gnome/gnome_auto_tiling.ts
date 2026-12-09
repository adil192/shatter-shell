import type Meta from 'gi://Meta';

import type { Fork } from '../core/tree/fork.js';
import type { Ext } from '../extension.js';
import type { ExtensionSettings } from '../settings.js';
import type { StackTabBar } from '../stack_tab_bar.js';

import { Forest } from '../core/tree/forest.js';
import { Log } from '../log.js';
import { MutterWorkspaces } from './mutter_workspaces.js';
import { GnomeForest, type GnomeForestJson } from './tree/gnome_forest.js';

/** Switches auto-tiling on and off, keeping the setting and GNOME's edge tiling in step */
export class GnomeAutoTiling {
    constructor(
        private readonly settings: ExtensionSettings,
        private readonly ext: Ext,
    ) {}

    /** An auto-tiler over a new, empty forest */
    private create(): GnomeForest {
        const { ext } = this;
        return new GnomeForest(ext, new Forest<StackTabBar>(new MutterWorkspaces(), ext.sizes, Log));
    }

    /** An auto-tiler over the saved trees; fills `revived` with each revived fork by the id it was saved with */
    revive(json: GnomeForestJson, revived: Map<number, Fork>): GnomeForest {
        const gnome_forest = this.create();
        gnome_forest.revive(json, revived);
        return gnome_forest;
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
            ext.show_border_on_focused();
        }
    }

    /** Switches auto-tiling on and tiles the open windows */
    on() {
        const { ext, settings } = this;
        settings.set_edge_tiling(false);

        const original_workspace = ext.active_workspace();

        const gnome_forest = this.create();
        ext.gnome_forest = gnome_forest;

        settings.set_tile_by_default(true);

        for (const window of ext.windows.values()) {
            if (!window.is_tilable()) continue;
            if (!window.meta.get_compositor_private<Meta.WindowActor | null>()) continue;
            if (window.meta.minimized) continue;

            gnome_forest.auto_tile(window, true);
        }

        ext.register_fn(() => ext.switch_to_workspace(original_workspace));
    }
}
