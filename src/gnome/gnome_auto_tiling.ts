import type Meta from 'gi://Meta';

import type { Ext } from '../extension.js';
import type { ExtensionSettings } from '../settings.js';

import { Forest } from '../forest.js';
import { Log } from '../log.js';
import { GnomeForest } from './gnome_forest.js';

/** Switches auto-tiling on and off, keeping the setting and GNOME's edge tiling in step */
export class GnomeAutoTiling {
    constructor(
        private readonly settings: ExtensionSettings,
        private readonly ext: Ext,
    ) {}

    /** An auto-tiler over a new, empty forest */
    private create(): GnomeForest {
        const { ext } = this;
        return new GnomeForest(ext, new Forest());
    }

    /** Switches auto-tiling on or off to match the tile-by-default setting */
    apply_setting() {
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
        this.settings.set_tile_by_default(!this.settings.get_tile_by_default());
    }

    /**
     * Switches auto-tiling off and re-enables GNOME's edge tiling.
     *
     * This keeps tile-by-default, so that disabling the extension doesn't change the user's choice.
     * To switch auto-tiling off for the user, change the setting.
     */
    off() {
        const { ext, settings } = this;

        settings.set_edge_tiling(true);

        if (ext.gnome_forest) {
            ext.gnome_forest.destroy();
            ext.gnome_forest = null;
        }

        if (settings.get_active_hint()) {
            ext.show_border_on_focused();
        }
    }

    /** Switches auto-tiling on and tiles the open windows */
    private on() {
        const { ext, settings } = this;
        if (ext.gnome_forest) {
            Log.warn('auto-tiling is already on');
            return;
        }

        settings.set_edge_tiling(false);

        const original_workspace = ext.active_workspace();

        const gnome_forest = this.create();
        ext.gnome_forest = gnome_forest;

        for (const window of ext.windows.values()) {
            if (!window.is_tilable()) continue;
            if (!window.meta.get_compositor_private<Meta.WindowActor | null>()) continue;
            if (window.meta.minimized) continue;

            gnome_forest.auto_tile(window, true);
        }

        ext.register_fn(() => ext.switch_to_workspace(original_workspace));
    }
}
