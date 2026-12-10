import type Meta from 'gi://Meta';

import type { Ext } from '../../extension.js';

import { Dispatcher } from '../../core/events/dispatcher.js';
import {
    Later,
    MonitorsChanged,
    OverviewShown,
    type ShatterEvent,
    WindowChanged,
    WindowFullscreenChanged,
    WindowMaximizeChanged,
    WindowMinimizeChanged,
    WindowMoveDue,
    WindowResized,
    WindowWorkspaceChanged,
} from '../../core/events/events.js';
import { GShatterWindow } from '../windows/g_shatter_window.js';
import { WindowCreated } from '../windows/window_created.js';
import { GnomeMainLoop } from './gnome_main_loop.js';

/** The extension's event queue, and where each event goes */
export class GnomeEvents {
    private readonly dispatcher = new Dispatcher(new GnomeMainLoop(), event => this.run(event));

    constructor(private readonly ext: Ext) {}

    /** Registers an event to be executed in the event loop */
    register(event: ShatterEvent) {
        this.dispatcher.push(event);
    }

    /** Drops the events still waiting in the event loop */
    clear_events() {
        this.dispatcher.clear();
    }

    /** Registers a generic callback to be executed in the event loop. */
    register_fn(callback: () => void, name?: string) {
        this.register(new Later(callback, name));
    }

    /** Handles an event from the event loop */
    run(event: ShatterEvent) {
        if (event instanceof Later) {
            event.callback();
        } else if (event instanceof WindowMoveDue) {
            this.ext.gnome_windows.apply_move(GShatterWindow.of(event.window));
        } else if (event instanceof WindowChanged) {
            const win = GShatterWindow.of(event.window);

            /** Validate that the window's actor still exists. */
            if (!win.actor_exists()) return;

            if (event instanceof WindowMaximizeChanged) {
                this.ext.gnome_grab.cancel();
                this.ext.gnome_windows.on_maximize(win);
            } else if (event instanceof WindowMinimizeChanged) {
                this.ext.gnome_grab.cancel();
                this.ext.gnome_windows.on_minimize(win);
            } else if (event instanceof WindowResized) {
                if (this.ext.gnome_forest && !win.is_maximized() && !win.meta.is_fullscreen()) {
                    this.ext.gnome_forest.reflow(win);
                }
            } else if (event instanceof WindowWorkspaceChanged) {
                this.ext.gnome_windows.on_workspace_changed(win);
            } else if (event instanceof WindowFullscreenChanged) {
                if (this.ext.gnome_forest) {
                    const attachment = win.leaf?.parent ?? null;
                    if (attachment) {
                        if (!win.meta.is_fullscreen()) this.ext.gnome_forest.reflow(win);
                    }
                }
            }
        } else if (event instanceof WindowCreated) {
            const actor = event.meta.get_compositor_private<Meta.WindowActor | null>();
            if (!actor) return;

            this.ext.gnome_windows.on_window_create(event.meta, actor, event.is_new_window);
        } else if (event instanceof MonitorsChanged) {
            this.ext.gnome_monitors.update_display_configuration();
        } else if (event instanceof OverviewShown) {
            this.ext.on_overview_shown();
        }
    }
}
