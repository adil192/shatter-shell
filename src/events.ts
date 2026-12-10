import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';

import type { Ext } from './extension.js';

import * as Window from './gnome/windows/g_shatter_window.js';

/** Events handled by the extension's system. */
export type ExtEvent = CallbackEvent | WindowMove | CreateWindow | WindowEvent | GlobalEventMessage;

/** Event with generic callback */
interface CallbackEvent {
    tag: 'callback';
    callback: () => void;
    name?: string;
}

/** Event that moves a registered window */
interface WindowMove {
    tag: 'window_move';
    window: Window.GShatterWindow;
}

/** Event that registers a new window */
interface CreateWindow {
    tag: 'window_create';
    window: Meta.Window;
    /** Window animation disabled for new windows */
    is_new_window: boolean;
}

interface WindowEvent {
    tag: 'window_event';
    window: Window.GShatterWindow;
    event: WindowEventType;
}

interface GlobalEventMessage {
    tag: 'global';
    event: GlobalEvent;
}

export enum GlobalEvent {
    MonitorsChanged,
    OverviewShown,
}

/** The type of event triggered on a window */
export enum WindowEventType {
    Size,
    Workspace,
    Minimize,
    Maximize,
    Fullscreen,
}

export function global(event: GlobalEvent): GlobalEventMessage {
    return { tag: 'global', event };
}

export function window_move(ext: Ext, window: Window.GShatterWindow, rect: Mtk.Rectangle): WindowMove {
    ext.gnome_windows.movements.set(window.id, rect);
    return { tag: 'window_move', window };
}

export function window_event(window: Window.GShatterWindow, event: WindowEventType): WindowEvent {
    return { tag: 'window_event', window, event };
}
