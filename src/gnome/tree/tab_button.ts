import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import type * as Settings from '../settings/settings.js';
import type { GShatterWindow } from '../windows/g_shatter_window.js';

export enum TabActive {
    active,
    inactive,
    urgent,
}

const TAB_ICON_SIZE = 17 as const;

/** With 4 pixels of padding, this makes the close button a 24 pixel circle, as in libadwaita. */
const CLOSE_ICON_SIZE = 16 as const;

export class TabButton extends St.Button {
    static {
        GObject.registerClass(this);
    }

    declare _title: St.Label;
    declare _inner: St.BoxLayout;
    declare _settings: Settings.ExtensionSettings;

    constructor(window: GShatterWindow, settings: Settings.ExtensionSettings) {
        super({
            x_expand: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.FILL,
            toggle_mode: true,
            accessible_role: Atk.Role.PAGE_TAB,
        });
        this._settings = settings;

        const icon = window.icon(TAB_ICON_SIZE);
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
                icon_size: CLOSE_ICON_SIZE,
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

        const container = (this._inner = new St.BoxLayout({
            y_expand: true,
            y_align: Clutter.ActorAlign.FILL,
            style_class: 'shatter-shell-tab-inner',
        }));
        container.add_child(icon);
        container.add_child(title);
        container.add_child(close_button);
        this.child = container;

        // A middle click closes the tab's window, as in browsers. The button's click gesture takes the
        // release before it bubbles, so it's caught on the way down.
        this.connect('captured-event', (_actor: Clutter.Actor, event: Clutter.Event) => {
            if (event.type() !== Clutter.EventType.BUTTON_RELEASE) return Clutter.EVENT_PROPAGATE;
            if (event.get_button() !== Clutter.BUTTON_MIDDLE) return Clutter.EVENT_PROPAGATE;
            window.meta.delete(global.get_current_time());
            return Clutter.EVENT_STOP;
        });

        this.update_style();
    }

    set_title(text: string) {
        this._title.text = text;
    }

    /** Applies the current tab settings. St already applies the display scale to style pixels. */
    update_style() {
        this._inner.set_style(`border-radius: ${this._settings.get_tab_border_radius()}px;`);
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
