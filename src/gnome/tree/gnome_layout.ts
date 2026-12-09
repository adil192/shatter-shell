import type { Layout } from '../../core/tree/layout.js';
import type { Ext } from '../../extension.js';

import { TAB_HEIGHT_UNSCALED } from '../../stack_tab_bar.js';

export class GnomeLayout {
    constructor(private readonly ext: Ext) {}

    layout(): Layout {
        const { ext } = this;
        return {
            gap_inner: ext.sizes.gap_inner,
            gap_inner_half: ext.sizes.gap_inner_half,
            tab_height: () => ext.sizes.scale * TAB_HEIGHT_UNSCALED,
            manually_moved: () => ext.grab.window !== null || ext.gnome_tiling_mode.resizing_window,
        };
    }
}
