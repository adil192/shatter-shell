import GLib from 'gi://GLib';

import type { MainLoop } from '../../core/events/main_loop.js';

/** GLib's main loop, at the default priority */
export class GnomeMainLoop implements MainLoop {
    idle(tick: () => boolean): number {
        return GLib.idle_add(GLib.PRIORITY_DEFAULT, () => (tick() ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE));
    }

    remove(source: number) {
        GLib.source_remove(source);
    }
}
