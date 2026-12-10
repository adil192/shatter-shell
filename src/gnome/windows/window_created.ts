import type Meta from 'gi://Meta';

import { ShatterEvent } from '../../core/events/events.js';

/** Mutter created a window, or the extension found one already open */
export class WindowCreated extends ShatterEvent {
    readonly kind = 'window_created';

    constructor(
        readonly meta: Meta.Window,
        /** False for a window that was open before the extension started */
        readonly is_new_window: boolean,
    ) {
        super();
    }
}
