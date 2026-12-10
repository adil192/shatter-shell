import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {
    PopupBaseMenuItem,
    PopupMenuItem,
    PopupSeparatorMenuItem,
    PopupMenu,
} from 'resource:///org/gnome/shell/ui/popupMenu.js';

import type { Ext } from '../../ext.js';

import { get_current_path } from '../../paths.js';
import { number_entry, toggle } from './menu_items.js';
// import * as Settings from '../settings/settings.js';

export class Indicator {
    button;

    private readonly settings: Gio.Settings;

    toggle_tiled;
    toggle_active;
    border_radius;

    entry_gaps;

    constructor(ext: Ext) {
        const path = get_current_path();
        const auto_on_icon = Gio.icon_new_for_string(`${path}/icons/shatter-shell-auto-on-symbolic.svg`);
        const auto_off_icon = Gio.icon_new_for_string(`${path}/icons/shatter-shell-auto-off-symbolic.svg`);

        this.button = new PanelMenu.Button(0.5, _('Shatter Shell Settings'));
        const icon = new St.Icon({
            gicon: ext.settings.get_tile_by_default() ? auto_on_icon : auto_off_icon,
            style_class: 'system-status-icon',
        });

        this.button.add_child(icon);

        // oxlint-disable-next-line typescript/no-unsafe-type-assertion (not PopupDummyMenu)
        const bm = this.button.menu as PopupMenu;

        this.toggle_tiled = tiled(ext);

        // Keep the toggle and icon consistent with settings
        this.settings = ext.settings.ext;
        this.settings.connect_object(
            'changed::tile-by-default',
            () => {
                const auto_tiling_on = ext.settings.get_tile_by_default();
                this.toggle_tiled.setToggleState(auto_tiling_on);
                icon.gicon = auto_tiling_on ? auto_on_icon : auto_off_icon;
            },
            this,
        );

        this.toggle_active = toggle(_('Show active hint'), ext.settings.get_active_hint(), toggle => {
            ext.settings.set_active_hint(toggle.state);
        });
        this.settings.connect_object(
            'changed::active-hint',
            () => this.toggle_active.setToggleState(ext.settings.get_active_hint()),
            this,
        );

        this.entry_gaps = number_entry(_('Gaps'), ext.settings.get_gap_inner(), value => {
            ext.settings.set_gap_inner(value);
            ext.settings.set_gap_outer(value);
        });

        this.border_radius = number_entry(
            _('Active border radius'),
            {
                value: ext.settings.get_active_hint_border_radius_gtk(),
                min: 0,
                max: 30,
            },
            value => {
                ext.settings.set_active_hint_border_radius_gtk(value);
                ext.settings.set_active_hint_border_radius_non_gtk(Math.ceil(value / 2));
            },
        );

        bm.addMenuItem(this.toggle_tiled);
        bm.addMenuItem(floating_window_exceptions(ext, bm));
        bm.addMenuItem(more_settings(ext, bm));

        bm.addMenuItem(new PopupSeparatorMenuItem());
        bm.addMenuItem(shortcuts(bm));
        bm.addMenuItem(new PopupSeparatorMenuItem());

        bm.addMenuItem(this.toggle_active);
        bm.addMenuItem(this.border_radius);

        // CSS Selector
        bm.addMenuItem(color_selector(ext, bm));

        bm.addMenuItem(this.entry_gaps);
    }

    destroy() {
        this.settings.disconnect_object(this);
        this.button.destroy();
    }
}

function close_menu_after_300ms(ext: Ext, menu: PopupMenu) {
    const source = GLib.timeout_add(GLib.PRIORITY_LOW, 300, () => {
        menu.close();
        ext.timeouts.delete(source);
        return GLib.SOURCE_REMOVE;
    });
    menu.connect('destroy', () => {
        if (ext.timeouts.delete(source)) GLib.source_remove(source);
    });
    ext.timeouts.add(source);
}

function floating_window_exceptions(ext: Ext, menu: PopupMenu) {
    const widget = new St.BoxLayout({ orientation: Clutter.Orientation.HORIZONTAL, x_expand: true });
    widget.add_child(new St.Label({ text: _('Floating window exceptions'), x_expand: true }));
    widget.add_child(new St.Icon({ icon_name: 'go-next-symbolic', icon_size: 16 }));

    const base = new PopupBaseMenuItem();
    base.add_child(widget);
    base.connect('activate', () => {
        ext.gnome_exceptions.open();
        close_menu_after_300ms(ext, menu);
    });

    return base;
}

function more_settings(ext: Ext, menu: PopupMenu) {
    const widget = new St.BoxLayout({ orientation: Clutter.Orientation.HORIZONTAL, x_expand: true });
    widget.add_child(new St.Label({ text: _('More settings'), x_expand: true }));
    widget.add_child(new St.Icon({ icon_name: 'go-next-symbolic', icon_size: 16 }));

    const base = new PopupBaseMenuItem();
    base.add_child(widget);
    base.connect('activate', () => {
        ext.extension?.openPreferences();
        close_menu_after_300ms(ext, menu);
    });

    return base;
}

function shortcuts(menu: PopupMenu) {
    const layout_manager = new Clutter.GridLayout({ orientation: Clutter.Orientation.HORIZONTAL });
    const widget = new St.Widget({ layout_manager, x_expand: true });

    const item = new PopupBaseMenuItem();
    item.add_child(widget);
    item.connect('activate', () => {
        openShortcutsDialog();
        menu.close();
    });

    layout_manager.set_row_spacing(12);
    layout_manager.set_column_spacing(30);
    layout_manager.attach(St.Label.new(_('Shortcuts')), 0, 0, 2, 1);

    const importantShortcuts = [
        [_('Toggle tiling'), _('Super Y')],
        [_('Navigate windows'), _('Super ↑↓←→')],
    ] as const;

    importantShortcuts.forEach((shortcut, idx) => {
        const key = St.Label.new(shortcut[0]);
        key.get_clutter_text().set_margin_left(12);

        const val = St.Label.new(shortcut[1]);
        val.set_x_align(Clutter.ActorAlign.END);

        layout_manager.attach(key, 0, idx + 1, 1, 1);
        layout_manager.attach(val, 1, idx + 1, 1, 1);
    });

    const viewAll = St.Label.new(_('View all...'));
    viewAll.get_clutter_text().set_margin_left(12);
    layout_manager.attach(viewAll, 0, importantShortcuts.length + 1, 2, 1);

    return item;
}

function tiled(ext: Ext) {
    return toggle(_('Tile windows'), null != ext.gnome_forest, (_, shouldTile) => {
        if (shouldTile) {
            ext.gnome_auto_tiling.on();
        } else {
            ext.gnome_auto_tiling.off();
        }
    });
}

function color_selector(ext: Ext, menu: PopupMenu) {
    const color_selector_item = new PopupMenuItem(_('Active hint color'));
    const color_button = new St.Button();
    const settings = ext.settings;
    const hint_color_rgba = settings.get_hint_color_rgba();

    // TODO, find a way to expand the button text, :)
    color_button.label = '           '; // blank for now
    color_button.set_style(`background-color: ${hint_color_rgba}; border: 2px solid lightgray; border-radius: 2px`);

    settings.ext.connect('changed', (_, key) => {
        if (key === 'hint-color-rgba') {
            const hint_color_rgba = settings.get_hint_color_rgba();
            color_button.set_style(
                `background-color: ${hint_color_rgba}; border: 2px solid lightgray; border-radius: 2px`,
            );
        }
    });

    color_button.set_x_align(Clutter.ActorAlign.END);
    color_button.set_x_expand(false);

    color_selector_item.label.get_clutter_text().set_x_expand(true);
    color_selector_item.label.set_y_align(Clutter.ActorAlign.CENTER);

    color_selector_item.add_child(color_button);
    color_button.connect('button-press-event', () => {
        const path = get_current_path() + '/apps/color_dialog/main.js';
        const resp = GLib.spawn_command_line_async(`gjs --module "${path}"`);
        if (!resp) return;

        close_menu_after_300ms(ext, menu);
    });

    return color_selector_item;
}

function openShortcutsDialog() {
    const path = get_current_path() + '/apps/shortcuts_dialog/main.js';
    return GLib.spawn_command_line_async(`gjs --module "${path}"`);
}
