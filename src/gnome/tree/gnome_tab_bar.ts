import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import St from 'gi://St';

import type { SignalID, WindowID } from '../../core/common/ids.js';
import type { Leaf } from '../../core/tree/leaf.js';
import type { TabBar } from '../../core/tree/tab_bar.js';
import type { Ext } from '../../ext.js';
import type * as Settings from '../settings/settings.js';

import { Log } from '../common/log.js';
import { GShatterWindow } from '../windows/g_shatter_window.js';
import { TabActive, TabButton } from './tab_button.js';

/** How far, in pixels, a pressed tab must move along the bar before it's dragged rather than clicked */
const TAB_DRAG_THRESHOLD = 8;

/** Space between the tab bar and the window. */
function get_tab_separation(ext: Ext): number {
    return ext.settings.get_tab_bar_gap() * ext.settings.get_size_unit() * ext.sizes.scale;
}

/** The tab bar's inline style. St already applies the display scale to style pixels. */
function get_tab_bar_style(settings: Settings.ExtensionSettings): string {
    const unit = settings.get_size_unit();
    const vertical = settings.get_tab_margin_vertical() * unit;
    const horizontal = settings.get_tab_margin_horizontal() * unit;

    // Spacing between tabs matches the margin at either end, rather than adding up to twice that
    let style = `border-radius: ${settings.get_tab_bar_border_radius()}px;`;
    style += ` padding: ${vertical}px ${horizontal}px; spacing: ${horizontal}px;`;
    return style;
}

/** Space a stack reserves above its windows: the tab bar plus the gap below it. */
export function get_tab_height(ext: Ext): number {
    return ext.settings.get_tab_bar_height() * ext.settings.get_size_unit() * ext.sizes.scale + get_tab_separation(ext);
}

interface Tab {
    id: WindowID;
    button: InstanceType<typeof TabButton>;
    button_signal: SignalID | null;
    signals: Array<SignalID>;
}

interface StackWidgets {
    tabs: St.Widget;
}

function stack_widgets_new(style: string): StackWidgets {
    const tabs = new St.BoxLayout({
        style_class: 'shatter-shell-stack',
        style,
        x_expand: true,
        accessible_role: Atk.Role.PAGE_TAB_LIST,
    });

    tabs.get_layout_manager()?.set_homogeneous(true);

    return { tabs };
}

export class GnomeTabBar implements TabBar {
    ext: Ext;

    widgets: StackWidgets | null = null;

    readonly node: Leaf;

    tabs: Array<Tab> = [];

    tab_height: number;
    tab_separation: number;

    stack_rect: Mtk.Rectangle = new Mtk.Rectangle({ x: 0, y: 0, width: 0, height: 0 });

    private active_signals: [Meta.Window, SignalID, SignalID] | null = null;

    private rect: Mtk.Rectangle = new Mtk.Rectangle({ x: 0, y: 0, width: 0, height: 0 });

    private restacker: SignalID = global.display.connect('restacked', () => this.restack());

    private focus_watcher: SignalID = global.display.connect('notify::focus-window', () => this.update_focus());

    private workspace_watchers: Array<SignalID> = [
        global.workspace_manager.connect('active-workspace-changed', () => this.restack_for_a_while()),
        global.workspace_manager.connect('workspace-removed', () => this.restack_for_a_while()),
    ];

    private restacking: number | null = null;

    private shown_active: WindowID | null = null;

    /** Restyles the bar when a setting of its look changes */
    private style_watchers: Array<SignalID>;

    private tabs_destroy: SignalID;

    constructor(ext: Ext, node: Leaf) {
        this.ext = ext;
        this.node = node;
        this.tab_height = get_tab_height(this.ext);
        this.tab_separation = get_tab_separation(this.ext);
        this.style_watchers = [
            'size-unit',
            'tab-bar-border-radius',
            'tab-margin-horizontal',
            'tab-margin-vertical',
            'tab-border-radius',
        ].map(key => ext.settings.ext.connect(`changed::${key}`, () => this.update_style()));

        this.widgets = stack_widgets_new(get_tab_bar_style(this.ext.settings));

        global.window_group.add_child(this.widgets.tabs);

        this.reposition();

        this.tabs_destroy = this.widgets.tabs.connect('destroy', () => this.recreate_widgets());
    }

    get active(): WindowID {
        return this.node.active.id;
    }

    get prev_active(): WindowID | null {
        return this.node.prev_active?.id ?? null;
    }

    get active_id(): number {
        return this.tabs.findIndex(tab => tab.id === this.active);
    }

    redraw() {
        if (!this.widgets) return;

        const windows = this.node.windows;
        const same =
            this.tabs.length === windows.length
            && this.tabs.every((tab, idx) => {
                const window = windows[idx];
                return window !== undefined && tab.id === window.id;
            });

        if (!same) {
            this.clear();
            for (const window of windows) this.add(GShatterWindow.of(window));
        }

        this.show_active();
        if (this.node.rect) this.update_positions(this.node.rect);
    }

    /** Adds a new window to the stack */
    add(window: GShatterWindow) {
        if (!this.widgets) return;

        const window_id = window.id;
        const active = window_id === this.active;

        const button = new TabButton(window, this.ext.settings);
        button.natural_height = this.tab_height - this.tab_separation;
        button.set_active(active ? TabActive.active : TabActive.inactive);

        const tab: Tab = { id: window_id, signals: [], button, button_signal: null };
        this.bind_hint_events(tab);
        this.tabs.push(tab);
        this.update_focus();
        this.watch_signals(tab, window);
        this.bind_drag(tab, button);
        this.widgets.tabs.add_child(button);

        if (active) {
            window.visibility.show_now();
        } else {
            window.visibility.hide_now();
        }
    }

    activate_prev() {
        if (this.prev_active !== null) this.activate(this.prev_active);
    }

    activate(window_id: WindowID) {
        this.node.activate(window_id);
    }

    private show_active() {
        const permitted = this.permitted_to_show();
        if (this.widgets) this.widgets.tabs.visible = permitted;

        this.active_connect(this.active_window().meta);

        for (const tab of this.tabs) {
            let tab_active: TabActive;

            this.window_exec(tab, tab.id, window => {
                if (this.active === tab.id) {
                    tab_active = TabActive.active;
                    window.visibility.fade_in();
                } else {
                    tab_active = TabActive.inactive;
                    window.visibility.fade_out();
                }

                tab.button.set_active(tab_active);
            });
        }

        this.reset_visibility(permitted);

        // The tab bar goes above the window that it shows
        if (this.shown_active !== this.active) {
            this.shown_active = this.active;
            this.restack();
        }
    }

    /** Connects `on_window_changed` callbacks to the newly-active window */
    private active_connect(window: Meta.Window) {
        // Disconnect before attaching new window as active window
        this.active_disconnect();

        this.active_reconnect(window);
    }

    private active_reconnect(window: Meta.Window) {
        // Attach this callback on both signals of the window
        const on_window_changed = () =>
            this.on_grab(() => {
                this.update_positions(this.active_window().meta.get_frame_rect());
                this.window_changed();
            });

        this.active_signals = [
            window,
            window.connect('size-changed', on_window_changed),
            window.connect('position-changed', on_window_changed),
        ];
    }

    /** Disconnects signals from the active window in the stack */
    private active_disconnect() {
        if (this.active_signals) {
            const [meta, ...signals] = this.active_signals;
            for (const s of signals) meta.disconnect(s);
        }

        this.active_signals = null;
    }

    private active_window(): GShatterWindow {
        return GShatterWindow.of(this.node.active);
    }

    private active_meta(): Meta.Window {
        return this.active_window().meta;
    }

    private bind_hint_events(tab: Tab) {
        const settings = this.ext.settings;
        const button = tab.button;
        const change_id = settings.ext.connect('changed', (_, key) => {
            if (key === 'hint-color-rgba') {
                const active = tab.id === this.active;
                button.set_active(active ? TabActive.active : TabActive.inactive);
            }
            return false;
        });
        button.connect('destroy', () => {
            settings.ext.disconnect(change_id);
        });
        const active = tab.id === this.active;
        button.set_active(active ? TabActive.active : TabActive.inactive);
    }

    /** Clears watched tabs and removes all tabs */
    clear() {
        this.active_disconnect();
        for (const c of this.tabs.splice(0)) this.tab_disconnect(c);
        this.widgets?.tabs.destroy_all_children();
    }

    /** Disconnects a tab from the stack */
    tab_disconnect(c: Tab) {
        const window = this.ext.gnome_windows.windows.get(c.id);
        if (window) {
            for (const s of c.signals) window.meta.disconnect(s);
            if (this.permitted_to_show()) window.visibility.fade_in();
        }

        c.signals = [];

        if (c.button_signal != null) {
            c.button.disconnect(c.button_signal);
            c.button_signal = null;
        }
    }

    /** Disconnects this stack's signal, and destroys its widgets */
    destroy() {
        global.display.disconnect(this.restacker);
        global.display.disconnect(this.focus_watcher);
        for (const id of this.workspace_watchers) global.workspace_manager.disconnect(id);
        for (const id of this.style_watchers) this.ext.settings.ext.disconnect(id);
        if (this.restacking !== null) GLib.source_remove(this.restacking);
        this.restacking = null;
        this.active_disconnect();

        // Disconnect stack signals from each window, and unhide them.
        for (const c of this.tabs) {
            this.tab_disconnect(c);
            if (this.permitted_to_show()) this.ext.gnome_windows.windows.get(c.id)?.visibility.fade_in();
        }

        for (const c of this.tabs) c.button.destroy();

        if (this.widgets) {
            const tabs = this.widgets.tabs;
            this.widgets = null;
            tabs.destroy();
        }
    }

    private on_grab(or: () => void) {
        if (this.ext.grab.window !== null) {
            if (this.ext.grab.window === this.active_window()) {
                if (this.widgets) {
                    const parent = this.widgets.tabs.get_parent();
                    const actor = this.active_meta().get_compositor_private<Meta.WindowActor | null>();
                    if (actor && parent) {
                        parent.set_child_below_sibling(this.widgets.tabs, actor);
                    }
                }

                return;
            }
        }

        or();
    }

    /** Workaround for when GNOME Shell destroys our widgets when they're reparented
     *  in an active workspace change. */
    recreate_widgets() {
        if (this.widgets !== null) {
            this.widgets.tabs.disconnect(this.tabs_destroy);
            this.widgets = stack_widgets_new(get_tab_bar_style(this.ext.settings));

            global.window_group.add_child(this.widgets.tabs);

            this.tabs_destroy = this.widgets.tabs.connect('destroy', () => this.recreate_widgets());

            this.active_disconnect();

            for (const c of this.tabs.splice(0)) {
                this.tab_disconnect(c);
                const window = this.ext.gnome_windows.windows.get(c.id);
                if (window) this.add(window);
            }

            this.update_positions(this.rect);
            this.restack();

            this.active_reconnect(this.active_meta());
        }
    }

    /** Repositions the stack, arranging the stack's actors around the active window */
    reposition() {
        if (!this.widgets) return;

        const window = this.active_window();
        const actor = window.meta.get_compositor_private<Meta.WindowActor | null>();
        if (!actor) {
            this.active_disconnect();
            return;
        }

        window.visibility.fade_in();

        const parent = actor.get_parent();

        if (!parent) {
            return;
        }

        const stack_parent = this.widgets.tabs.get_parent();
        if (stack_parent) {
            stack_parent.remove_child(this.widgets.tabs);
        }

        parent.add_child(this.widgets.tabs);

        // Reposition actors on the screen, being careful about not displaying over maximized windows
        if (
            !window.meta.is_fullscreen()
            && !window.is_maximized()
            && !this.ext.gnome_windows.maximized_on_active_display()
        ) {
            parent.set_child_above_sibling(this.widgets.tabs, actor);
        } else {
            parent.set_child_below_sibling(this.widgets.tabs, actor);
        }
    }

    /** Whether the stack is permitted to show on the active workspace. */
    permitted_to_show(): boolean {
        const active = global.workspace_manager.get_active_workspace();
        const window = this.active_meta();
        return window.located_on_workspace(active);
    }

    reset_visibility(permitted: boolean) {
        let idx = 0;

        for (const c of this.tabs) {
            this.window_exec(c, c.id, window => {
                if (this.active_id === idx) {
                    if (permitted) {
                        window.visibility.fade_in();
                    } else {
                        window.visibility.restore_opacity();
                    }
                } else {
                    window.visibility.fade_out();
                }
            });

            idx += 1;
        }
    }

    /** Repositions the stack, and hides all but the active window in the stack */
    restack() {
        this.on_grab(() => {
            if (!this.widgets) return;

            const permitted = this.permitted_to_show();

            this.widgets.tabs.visible = permitted;

            if (permitted) this.reposition();

            this.reset_visibility(permitted);
        });
    }

    // GNOME Shell shows the windows that a stack hides for a while after the workspace changes
    private restack_for_a_while() {
        if (this.restacking !== null) GLib.source_remove(this.restacking);

        let attempts = 0;
        this.restacking = GLib.timeout_add(GLib.PRIORITY_LOW, 50, () => {
            this.restack();

            if (attempts < 10) {
                ++attempts;
                return GLib.SOURCE_CONTINUE;
            }

            this.restacking = null;
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Draws the tabs at half opacity unless the stack has the focused window, as libadwaita does with unfocused header bars. */
    private update_focus() {
        const focus_window = global.display.focus_window;
        const focused = this.tabs.some(tab => this.ext.gnome_windows.windows.get(tab.id)?.meta === focus_window);

        for (const tab of this.tabs) tab.button.opacity = focused ? 255 : 128;
    }

    /** Changes visibility of the stack's actors */
    private set_visible(visible: boolean) {
        if (!this.widgets) return;

        this.widgets.tabs.visible = visible;

        if (visible) {
            this.widgets.tabs.show();
        } else {
            this.widgets.tabs.hide();
        }
    }

    /** Applies the current tab bar settings to the stack's actors */
    update_style() {
        if (!this.widgets) return;

        this.widgets.tabs.set_style(get_tab_bar_style(this.ext.settings));
        for (const tab of this.tabs) tab.button.update_style();
    }

    /** Updates the dimensions and positions of the stack's actors */
    update_positions(rect: Mtk.Rectangle) {
        if (!this.widgets) return;

        this.rect = rect;

        this.tab_height = get_tab_height(this.ext);
        this.tab_separation = get_tab_separation(this.ext);

        this.stack_rect = new Mtk.Rectangle({
            x: rect.x,
            y: rect.y - this.tab_height,
            width: rect.width,
            height: rect.height + this.tab_height,
        });

        this.widgets.tabs.x = rect.x;
        this.widgets.tabs.y = this.stack_rect.y;
        this.widgets.tabs.height = this.tab_height - this.tab_separation;
        this.widgets.tabs.width = rect.width;
    }

    /** Lets a tab be dragged along the bar, to another place in the stack */
    private bind_drag(tab: Tab, button: St.Widget) {
        let start_x: number | null = null;
        let dragging = false;
        // Keeps the pointer's events coming to the tab while it's held, wherever the pointer goes
        let grab: Clutter.Grab | null = null;

        const end = () => {
            grab?.dismiss();
            grab = null;
            start_x = null;
            dragging = false;
        };

        button.connect('destroy', end);

        const { BUTTON_PRESS, MOTION, BUTTON_RELEASE } = Clutter.EventType;

        button.connect('captured-event', (_actor: Clutter.Actor, event: Clutter.Event) => {
            const type = event.type();

            if (type === BUTTON_PRESS) {
                if (event.get_button() === Clutter.BUTTON_PRIMARY && grab === null) {
                    start_x = event.get_coords()[0];
                    grab = global.stage.grab(button);
                }
            } else if (
                type === MOTION
                && start_x !== null
                && (event.get_state() & Clutter.ModifierType.BUTTON1_MASK) === 0
            ) {
                // The release went elsewhere, such as to another grab
                end();
            } else if (type === MOTION && start_x !== null && this.widgets) {
                const [x, y] = event.get_coords();
                const bar = this.widgets.tabs;
                const [, bar_y] = bar.get_transformed_position();
                const [, bar_height] = bar.get_transformed_size();

                if (y < bar_y - TAB_DRAG_THRESHOLD || y > bar_y + bar_height + TAB_DRAG_THRESHOLD) {
                    // Off the bar, the tab's window is dragged like any other, and dropped where it's let go
                    if (dragging) this.drop_tab(tab, bar.get_children().indexOf(button));
                    end();
                    this.drag_out(tab, event);
                    return Clutter.EVENT_STOP;
                }

                if (dragging || Math.abs(x - start_x) >= TAB_DRAG_THRESHOLD) {
                    dragging = true;

                    // The tabs are all as wide, so the pointer's share of the bar's width is the place
                    const [bar_x] = bar.get_transformed_position();
                    const [bar_width] = bar.get_transformed_size();
                    const count = bar.get_n_children();
                    const place = Math.max(0, Math.min(count - 1, Math.floor(((x - bar_x) / bar_width) * count)));
                    if (bar.get_child_at_index(place) !== button) bar.set_child_at_index(button, place);
                }
            } else if (type === BUTTON_RELEASE && event.get_button() === Clutter.BUTTON_PRIMARY) {
                if (dragging && this.widgets) this.drop_tab(tab, this.widgets.tabs.get_children().indexOf(button));
                end();
            }

            return Clutter.EVENT_PROPAGATE;
        });
    }

    /** Shows the tab's window and hands it to mutter's move grab, so that it's dropped like a window dragged by its title */
    private drag_out(tab: Tab, event: Clutter.Event) {
        this.window_exec(tab, tab.id, window => {
            this.activate(tab.id);
            window.visibility.show_now();
            window.meta.activate(event.get_time());

            const sprite = global.stage.context.get_backend().get_sprite(global.stage, event);
            try {
                window.meta.begin_grab_op(Meta.GrabOp.MOVING, sprite, event.get_time(), null);
            } catch (error) {
                // Mutter before 49 took a device and a sequence instead of a sprite
                Log.warn(`can't drag a tab out of its bar: ${error}`);
            }
        });
    }

    /** Moves a dragged tab to the place its button was dropped at, where the bar already shows it */
    private drop_tab(tab: Tab, place: number) {
        const from = this.tabs.indexOf(tab);
        if (from < 0 || place < 0) return;

        this.tabs.splice(from, 1);
        this.tabs.splice(place, 0, tab);
        this.node.move_to(tab.id, place);
    }

    private watch_signals(tab: Tab, window: GShatterWindow) {
        const window_id = window.id;
        const widget = tab.button;

        // Detach button signal if it's still attached
        if (tab.button_signal != null) widget.disconnect(tab.button_signal);

        // Connect tab-clicked signal
        tab.button_signal = widget.connect('clicked', () => {
            this.activate(window_id);
            this.window_exec(tab, window_id, window => {
                this.ext.gnome_events.register_fn(() => window.request_activate(false));
                this.reposition();
            });
        });

        // Detach signals if they're still attached
        for (const signal of tab.signals) window.meta.disconnect(signal);

        // Attach new signals
        tab.signals = [
            window.meta.connect('notify::title', () => {
                this.window_exec(tab, window_id, window => {
                    tab.button.set_title(window.title());
                });
            }),

            window.meta.connect('notify::urgent', () => {
                this.window_exec(tab, window_id, window => {
                    if (!window.meta.has_focus()) {
                        tab.button.set_active(TabActive.urgent);
                    }
                });
            }),

            window.meta.connect('notify::fullscreen', () => this.set_visible(!window.meta.is_fullscreen())),

            window.meta.connect('notify::maximized-horizontally', () => this.restack()),

            window.meta.connect('notify::maximized-vertically', () => this.restack()),
        ];
    }

    private window_changed() {
        this.ext.gnome_windows.show_border_on_focused();
    }

    private window_exec(tab: Tab, window_id: WindowID, func: (window: GShatterWindow) => void) {
        const window = this.ext.gnome_windows.windows.get(window_id);
        if (window && window.actor_exists()) {
            func(window);
        } else {
            this.tab_disconnect(tab);
        }
    }
}
