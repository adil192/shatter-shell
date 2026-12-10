import type { ShatterWindow } from '../windows/shatter_window.js';

/** Something that happened, or work to do, queued to run on the main loop */
export abstract class ShatterEvent {
    /** The event's name, for logs */
    abstract readonly kind: string;
}

/** Work to run once the main loop gets to it */
export class Later extends ShatterEvent {
    readonly kind = 'later';

    constructor(
        readonly callback: () => void,
        readonly name?: string,
    ) {
        super();
    }
}

/** The move queued for a window is due */
export class WindowMoveDue extends ShatterEvent {
    readonly kind = 'window_move_due';

    constructor(readonly window: ShatterWindow) {
        super();
    }
}

/** Something about a window changed, which is handled only while the window is still shown */
export abstract class WindowChanged extends ShatterEvent {
    constructor(readonly window: ShatterWindow) {
        super();
    }
}

/** The window was moved or resized, by the user or anyone else */
export class WindowResized extends WindowChanged {
    readonly kind = 'window_resized';
}

/** The window moved to another workspace or monitor */
export class WindowWorkspaceChanged extends WindowChanged {
    readonly kind = 'window_workspace_changed';
}

/** The window was minimized or unminimized */
export class WindowMinimizeChanged extends WindowChanged {
    readonly kind = 'window_minimize_changed';
}

/** The window was maximized or unmaximized */
export class WindowMaximizeChanged extends WindowChanged {
    readonly kind = 'window_maximize_changed';
}

/** The window was made fullscreen, or left it */
export class WindowFullscreenChanged extends WindowChanged {
    readonly kind = 'window_fullscreen_changed';
}

/** The monitors, or which of them have workspaces, changed */
export class MonitorsChanged extends ShatterEvent {
    readonly kind = 'monitors_changed';
}

/** The overview is being shown */
export class OverviewShown extends ShatterEvent {
    readonly kind = 'overview_shown';
}
