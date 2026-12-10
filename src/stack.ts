import type { TabBar } from './core/tab_bar.js';
import type { Entity } from './ecs.js';
import type { Ext } from './extension.js';
import type { GShatterWindow } from './gnome/g_shatter_window.js';
import type { NodeStack } from './node.js';
import type * as Settings from './settings.js';

import * as a from './arena.js';
import * as Ecs from './ecs.js';

const Arena = a.Arena;
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import St from 'gi://St';

import { Log } from './log.js';
import { MtkRectangleJson, rectFromJson, rectToJson } from './utils.js';

enum TabActive {
    active,
    inactive,
    urgent,
}

export const TAB_HEIGHT_UNSCALED = 43 as const;

/** Space between the tab bar and the window. This is already included in {@link TAB_HEIGHT_UNSCALED}. */
const TAB_SEPARATION_UNSCALED = 3 as const;

interface Tab {
    entity: Entity;
    button: number;
    button_signal: SignalID | null;
    signals: Array<SignalID>;
}

interface StackWidgets {
    tabs: St.Widget;
}

function stack_widgets_new(): StackWidgets {
    const tabs = new St.BoxLayout({
        style_class: 'shatter-shell-stack',
        x_expand: true,
        accessible_role: Atk.Role.PAGE_TAB_LIST,
    });

    tabs.get_layout_manager()?.set_homogeneous(true);

    return { tabs };
}

class TabButton extends St.Button {
    static {
        GObject.registerClass(this);
    }

    declare _title: St.Label;
    declare _settings: Settings.ExtensionSettings;

    constructor(window: GShatterWindow, settings: Settings.ExtensionSettings) {
        super({
            x_expand: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            toggle_mode: true,
            accessible_role: Atk.Role.PAGE_TAB,
        });
        this._settings = settings;

        const icon = window.icon(Math.floor(TAB_HEIGHT_UNSCALED * 0.4));
        icon.set_x_align(Clutter.ActorAlign.START);
        icon.set_style('padding: 4px; margin-left: 4px;');

        const title = (this._title = new St.Label({
            y_expand: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'padding-left: 4px; padding-right: 4px;',
            text: window.title(),
        }));

        const close_button = new St.Button({
            child: new St.Icon({
                icon_name: 'window-close-symbolic',
                icon_size: Math.floor(TAB_HEIGHT_UNSCALED * 0.4),
                y_align: Clutter.ActorAlign.CENTER,
            }),
            y_expand: true,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'shatter-shell-window-close',
        });
        const on_close = close_button.connect('clicked', () => {
            window.meta.delete(global.get_current_time());
            close_button.disconnect(on_close);
        });

        const container = new St.BoxLayout({
            y_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'shatter-shell-tab-inner',
        });
        container.add_child(icon);
        container.add_child(title);
        container.add_child(close_button);
        this.child = container;
    }

    set_title(text: string) {
        this._title.text = text;
    }

    set_active(tabActive: TabActive) {
        const hint_color_rgba = this._settings.get_hint_color_rgba();
        this.style = `--accent-color: ${hint_color_rgba};`;

        switch (tabActive) {
            case TabActive.active:
                this.style_class = 'shatter-shell-tab';
                this.checked = true;
                break;
            case TabActive.inactive:
                // Don't dismiss urgent state
                const wasUrgent = this.has_style_class_name('shatter-shell-tab-urgent');
                if (!wasUrgent) {
                    this.style_class = 'shatter-shell-tab';
                    this.checked = false;
                }
                break;
            case TabActive.urgent:
                this.style_class = 'shatter-shell-tab shatter-shell-tab-urgent';
                this.checked = true;
                break;
        }
    }
}

export type StackJson = {
    tabs: Entity[];
    rect: MtkRectangleJson;
};

export class Stack implements TabBar {
    ext: Ext;

    widgets: StackWidgets | null = null;

    readonly node: NodeStack;

    /** The currently active tab's index */
    active_id: number = 0;

    prev_active_id: number = 0;

    tabs: Array<Tab> = [];

    buttons: a.Arena<TabButton> = new Arena();

    tab_height: number;
    tab_separation: number;

    stack_rect: Mtk.Rectangle = new Mtk.Rectangle({ x: 0, y: 0, width: 0, height: 0 });

    private active_signals: [SignalID, SignalID] | null = null;

    private rect: Mtk.Rectangle = new Mtk.Rectangle({ x: 0, y: 0, width: 0, height: 0 });

    private restacker: SignalID = global.display.connect('restacked', () => this.restack());

    private focus_watcher: SignalID = global.display.connect('notify::focus-window', () => this.update_focus());

    private tabs_destroy: SignalID;

    constructor(ext: Ext, node: NodeStack) {
        this.ext = ext;
        this.node = node;
        this.tab_height = TAB_HEIGHT_UNSCALED * this.ext.sizes.scale;
        this.tab_separation = TAB_SEPARATION_UNSCALED * this.ext.sizes.scale;

        this.widgets = stack_widgets_new();

        global.window_group.add_child(this.widgets.tabs);

        this.reposition();

        this.tabs_destroy = this.widgets.tabs.connect('destroy', () => this.recreate_widgets());
    }

    toJson(): StackJson {
        return {
            rect: rectToJson(this.rect),
            tabs: this.tabs.map(tab => tab.entity),
        };
    }

    static fromJson(ext: Ext, json: StackJson, node: NodeStack): Stack {
        const stack = new Stack(ext, node);
        node.bar = stack;
        stack.update_positions(rectFromJson(json.rect));

        for (const entity of json.tabs) {
            const window = ext.windows.get(entity);
            if (window) stack.add(window);
        }

        const maybe_active_id = stack.tabs.findIndex(tab => Ecs.entity_eq(stack.active, tab.entity));
        stack.active_id = maybe_active_id === -1 ? 0 : maybe_active_id;
        stack.activate(stack.active);

        return stack;
    }

    get active(): Entity {
        return this.node.active.entity;
    }

    set active(entity: Entity) {
        const window = this.ext.windows.get(entity);
        if (window) this.node.active = window;
    }

    get prev_active(): Entity | null {
        return this.node.prev_active?.entity ?? null;
    }

    set prev_active(entity: Entity | null) {
        this.node.prev_active = entity === null ? null : (this.ext.windows.get(entity) ?? null);
    }

    /** Draws the tabs again, from the stack's windows */
    update() {
        if (!this.node.rect) {
            Log.warn('stack rect was null');
            return;
        }

        this.clear();
        for (const window of this.node.windows) this.add(window);

        this.update_positions(this.node.rect);
        this.auto_activate();
    }

    /** Adds a new window to the stack */
    add(window: GShatterWindow) {
        if (!this.widgets) return;

        const entity = window.entity;
        const active = Ecs.entity_eq(entity, this.active);

        const button = new TabButton(window, this.ext.settings);
        button.natural_height = this.tab_height - this.tab_separation;
        button.set_active(active ? TabActive.active : TabActive.inactive);
        const id = this.buttons.insert(button);

        const tab: Tab = { entity, signals: [], button: id, button_signal: null };
        this.bind_hint_events(tab);
        this.tabs.push(tab);
        this.update_focus();
        this.watch_signals(tab, window);
        this.widgets.tabs.add_child(button);

        if (active) {
            window.visibility.show_now();
        } else {
            window.visibility.hide_now();
        }
    }

    /** Activates a tab based on the previously active entry */
    auto_activate(): Entity | null {
        if (this.tabs.length === 0) return null;

        if (this.tabs.length <= this.active_id) {
            this.active_id = this.tabs.length - 1;
        }

        const c = this.tabs[this.active_id];
        if (!c) return null;

        this.activate(c.entity);
        return c.entity;
    }

    activate_prev() {
        if (this.prev_active) {
            this.activate(this.prev_active);
        }
    }

    /** Activates the tab of this entity, and hides other windows. */
    activate(entity: Entity) {
        const permitted = this.permitted_to_show();
        if (this.widgets) this.widgets.tabs.visible = permitted;

        const win = this.ext.windows.get(entity);
        if (!win) return;

        if (!Ecs.entity_eq(entity, this.active)) {
            this.prev_active = this.active;
            this.prev_active_id = this.active_id;
        }

        this.active_connect(win.meta, entity);

        let id = 0;
        for (const [_idx, tab] of this.tabs.entries()) {
            let tab_active: TabActive;

            this.window_exec(tab, tab.entity, window => {
                if (Ecs.entity_eq(entity, tab.entity)) {
                    this.active_id = id;
                    tab_active = TabActive.active;
                    window.visibility.fade_in();
                } else {
                    tab_active = TabActive.inactive;
                    window.visibility.fade_out();
                }

                const button = this.buttons.get(tab.button);
                if (button) {
                    button.set_active(tab_active);
                }
            });

            id += 1;
        }

        this.reset_visibility(permitted);
    }

    /** Connects `on_window_changed` callbacks to the newly-active window */
    private active_connect(window: Meta.Window, active: Entity) {
        // Disconnect before attaching new window as active window
        this.active_disconnect();

        // Memorize them for future calls
        this.active = active;

        this.active_reconnect(window);
    }

    private active_reconnect(window: Meta.Window) {
        // Attach this callback on both signals of the window
        const on_window_changed = () =>
            this.on_grab(() => {
                const window = this.ext.windows.get(this.active);
                if (window) {
                    this.update_positions(window.meta.get_frame_rect());
                    this.window_changed();
                } else {
                    this.active_disconnect();
                }
            });

        this.active_signals = [
            window.connect('size-changed', on_window_changed),
            window.connect('position-changed', on_window_changed),
        ];
    }

    /** Disconnects signals from the active window in the stack */
    private active_disconnect() {
        const active_meta = this.active_meta();

        if (this.active_signals && active_meta) {
            for (const s of this.active_signals) active_meta.disconnect(s);
        }

        this.active_signals = null;
    }

    private active_meta(): Meta.Window | undefined {
        return this.ext.windows.get(this.active)?.meta;
    }

    private bind_hint_events(tab: Tab) {
        const settings = this.ext.settings;
        const button = this.buttons.get(tab.button);
        if (button) {
            const change_id = settings.ext.connect('changed', (_, key) => {
                if (key === 'hint-color-rgba') {
                    const active = Ecs.entity_eq(tab.entity, this.active);
                    button.set_active(active ? TabActive.active : TabActive.inactive);
                }
                return false;
            });
            button.connect('destroy', () => {
                settings.ext.disconnect(change_id);
            });
            const active = Ecs.entity_eq(tab.entity, this.active);
            button.set_active(active ? TabActive.active : TabActive.inactive);
        }
    }

    /** Clears watched tabs and removes all tabs */
    clear() {
        this.active_disconnect();
        for (const c of this.tabs.splice(0)) this.tab_disconnect(c);
        this.widgets?.tabs.destroy_all_children();
        this.buttons.truncate(0);
    }

    /** Disconnects a tab from the stack */
    tab_disconnect(c: Tab) {
        const window = this.ext.windows.get(c.entity);
        if (window) {
            for (const s of c.signals) window.meta.disconnect(s);
            if (this.on_active_workspace()) window.visibility.fade_in();
        }

        c.signals = [];

        if (c.button_signal != null) {
            const b = this.buttons.get(c.button);
            if (b) {
                b.disconnect(c.button_signal);
                c.button_signal = null;
            }
        }
    }

    /** Deactivate the signals belonging to an entity */
    deactivate(w: GShatterWindow) {
        for (const c of this.tabs)
            if (Ecs.entity_eq(c.entity, w.entity)) {
                this.tab_disconnect(c);
            }

        if (this.active_signals && Ecs.entity_eq(this.active, w.entity)) {
            this.active_disconnect();
        }
    }

    /** Disconnects this stack's signal, and destroys its widgets */
    destroy() {
        global.display.disconnect(this.restacker);
        global.display.disconnect(this.focus_watcher);
        this.active_disconnect();

        // Disconnect stack signals from each window, and unhide them.
        for (const c of this.tabs) {
            this.tab_disconnect(c);
            if (this.on_active_workspace()) this.ext.windows.get(c.entity)?.visibility.fade_in();
        }

        for (const b of this.buttons.values()) {
            b.destroy();
        }
        this.buttons.truncate(0);

        if (this.widgets) {
            const tabs = this.widgets.tabs;
            this.widgets = null;
            tabs.destroy();
        }
    }

    private on_grab(or: () => void) {
        if (this.ext.grab.window !== null) {
            if (this.ext.grab.window === this.ext.windows.get(this.active)) {
                if (this.widgets) {
                    const parent = this.widgets.tabs.get_parent();
                    const actor = this.active_meta()?.get_compositor_private<Meta.WindowActor | null>();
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
            this.widgets = stack_widgets_new();

            global.window_group.add_child(this.widgets.tabs);

            this.tabs_destroy = this.widgets.tabs.connect('destroy', () => this.recreate_widgets());

            this.active_disconnect();

            for (const c of this.tabs.splice(0)) {
                this.tab_disconnect(c);
                const window = this.ext.windows.get(c.entity);
                if (window) this.add(window);
            }

            this.update_positions(this.rect);
            this.restack();

            const window = this.ext.windows.get(this.active);
            if (!window) return;

            this.active_reconnect(window.meta);
        }
    }

    remove_by_pos(idx: number) {
        const c = this.tabs[idx];
        if (c) this.remove_tab_component(c, idx);
    }

    remove_tab_component(c: Tab, idx: number) {
        if (!this.widgets) return;

        this.tab_disconnect(c);

        const b = this.buttons.get(c.button);
        if (b) {
            this.widgets.tabs.remove_child(b);
            b.destroy();
            this.buttons.remove(c.button);
        }

        this.tabs.splice(idx, 1);
        this.update_focus();
    }

    /** Removes the tab associated with the entity */
    remove_tab(entity: Entity): number | null {
        if (!this.widgets) return null;

        if (this.prev_active && Ecs.entity_eq(entity, this.prev_active)) {
            this.prev_active = null;
            this.prev_active_id = 0;
        }
        const was_active = Ecs.entity_eq(entity, this.active);

        let idx = 0;
        for (const c of this.tabs) {
            if (Ecs.entity_eq(c.entity, entity)) {
                this.remove_tab_component(c, idx);

                // Adjust further indices
                if (this.active_id > idx) this.active_id -= 1;
                if (this.prev_active_id > idx) this.prev_active_id -= 1;
                if (this.tabs.length) {
                    if (this.active_id >= this.tabs.length) this.active_id = this.tabs.length - 1;
                    if (this.prev_active_id >= this.tabs.length) this.prev_active_id = this.tabs.length - 1;
                }

                if (was_active && this.prev_active && this.tabs.length) {
                    // Go to prev_active tab if current tab closed
                    this.activate(this.prev_active);
                    // Don't hold a reference to this removed tab
                    this.prev_active = null;
                    this.prev_active_id = 0;
                }

                return idx;
            }
            idx += 1;
        }

        return null;
    }

    replace(window: GShatterWindow) {
        if (!this.widgets) return;
        const tab = this.tabs[this.active_id];
        const actor = window.meta.get_compositor_private<Meta.WindowActor | null>();
        if (tab && actor) {
            this.tab_disconnect(tab);

            if (Ecs.entity_eq(window.entity, this.active)) {
                this.active_connect(window.meta, window.entity);
                window.visibility.fade_in();
            } else {
                window.visibility.fade_out();
            }

            this.watch_signals(tab, window);
            this.buttons.get(tab.button)?.set_title(window.title());
            this.activate(window.entity);
        }
    }

    /** Repositions the stack, arranging the stack's actors around the active window */
    reposition() {
        if (!this.widgets) return;

        const window = this.ext.windows.get(this.active);
        if (!window) return;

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
        if (!window.meta.is_fullscreen() && !window.is_maximized() && !this.ext.maximized_on_active_display()) {
            parent.set_child_above_sibling(this.widgets.tabs, actor);
        } else {
            parent.set_child_below_sibling(this.widgets.tabs, actor);
        }
    }

    private on_active_workspace(): boolean {
        return this.active_meta()?.get_workspace() === global.workspace_manager.get_active_workspace();
    }

    /** Whether the stack is permitted to show on the active workspace. */
    permitted_to_show(): boolean {
        const active = global.workspace_manager.get_active_workspace();
        const window = this.active_meta();
        return window?.located_on_workspace(active) ?? false;
    }

    reset_visibility(permitted: boolean) {
        let idx = 0;

        for (const c of this.tabs) {
            this.window_exec(c, c.entity, window => {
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

    /** Draws the tabs at half opacity unless the stack has the focused window, as libadwaita does with unfocused header bars. */
    private update_focus() {
        const focus_window = global.display.focus_window;
        const focused = this.tabs.some(tab => this.ext.windows.get(tab.entity)?.meta === focus_window);

        for (const tab of this.tabs) {
            const button = this.buttons.get(tab.button);
            if (button) button.opacity = focused ? 255 : 128;
        }
    }

    /** Changes visibility of the stack's actors */
    set_visible(visible: boolean) {
        if (!this.widgets) return;

        this.widgets.tabs.visible = visible;

        if (visible) {
            this.widgets.tabs.show();
        } else {
            this.widgets.tabs.hide();
        }
    }

    /** Updates the dimensions and positions of the stack's actors */
    update_positions(rect: Mtk.Rectangle) {
        if (!this.widgets) return;

        this.rect = rect;

        this.tab_height = TAB_HEIGHT_UNSCALED * this.ext.sizes.scale;
        this.tab_separation = TAB_SEPARATION_UNSCALED * this.ext.sizes.scale;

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

    private watch_signals(tab: Tab, window: GShatterWindow) {
        const entity = window.entity;
        const widget = this.buttons.get(tab.button);
        if (!widget) return;

        // Detach button signal if it's still attached
        if (tab.button_signal != null) widget.disconnect(tab.button_signal);

        // Connect tab-clicked signal
        tab.button_signal = widget.connect('clicked', () => {
            this.activate(entity);
            this.window_exec(tab, entity, window => {
                if (!window.actor_exists()) return;

                window.visibility.fade_in();
                this.ext.register_fn(() => window.request_activate(false));

                this.reposition();

                for (const comp of this.tabs) {
                    this.buttons.get(comp.button)?.set_active(TabActive.inactive);
                }
                widget.set_active(TabActive.active);
            });
        });

        // Detach signals if they're still attached
        for (const signal of tab.signals) window.meta.disconnect(signal);

        // Attach new signals
        tab.signals = [
            window.meta.connect('notify::title', () => {
                this.window_exec(tab, entity, window => {
                    this.buttons.get(tab.button)?.set_title(window.title());
                });
            }),

            window.meta.connect('notify::urgent', () => {
                this.window_exec(tab, entity, window => {
                    if (!window.meta.has_focus()) {
                        this.buttons.get(tab.button)?.set_active(TabActive.urgent);
                    }
                });
            }),
        ];
    }

    private window_changed() {
        this.ext.show_border_on_focused();
    }

    private window_exec(tab: Tab, entity: Entity, func: (window: GShatterWindow) => void) {
        const window = this.ext.windows.get(entity);
        if (window && window.actor_exists()) {
            func(window);
        } else {
            this.tab_disconnect(tab);
        }
    }
}
