import type { Layout } from '../../core/tree/layout.js';
import type { Ext } from '../../ext.js';

import { get_tab_height } from './gnome_tab_bar.js';

export class GnomeLayout {
    constructor(private readonly ext: Ext) {}

    layout(): Layout {
        const { ext } = this;
        return {
            gap_inner: ext.sizes.gap_inner,
            gap_inner_half: ext.sizes.gap_inner_half,
            tab_height: () => get_tab_height(ext),
            manually_moved: () => ext.grab.window !== null || ext.gnome_tiling_mode.resizing_window,
        };
    }
}
