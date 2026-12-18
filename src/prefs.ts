import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';
const Settings = Gio.Settings;
import {
    ExtensionPreferences,
    gettext as _,
    pgettext,
} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { LogLevel } from './core/common/log_level.js';
import { FocusPosition } from './core/focus_position.js';
import * as settings from './gnome/settings/settings.js';

function unit_row(
    title: string,
    subtitle: string,
    lower: number,
    upper: number,
    value: number,
    set_value: (value: number) => void,
) {
    const row = new Adw.SpinRow({
        title,
        subtitle,
        adjustment: new Gtk.Adjustment({ lower, upper, value, step_increment: 1, page_increment: 1 }),
        numeric: true,
        digits: 0,
        snap_to_ticks: true,
    });
    row.connect('notify::value', row => {
        set_value(row.value);
        Settings.sync();
    });
    return row;
}

export default class ShatterShellPreferences extends ExtensionPreferences {
    override fillPreferencesWindow(window: Adw.PreferencesWindow) {
        const ext = new settings.ExtensionSettings();

        const page = new Adw.PreferencesPage();
        window.add(page);
        window.default_height = 720;

        {
            const group = new Adw.PreferencesGroup({ title: _('General') });
            page.add(group);

            {
                const row = new Adw.ComboRow({
                    title: _('Animate window movements'),
                    subtitle: _("Smoothly transition tiled windows' sizes and positions"),
                    model: Gtk.StringList.new([_('System default'), _('On'), _('Off')]),
                    selected: ext.get_animate_windows_enum(),
                });
                row.connect('notify::selected', row => {
                    // oxlint-disable-next-line typescript/no-unsafe-enum-assignment
                    ext.set_animate_windows(row.selected);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SwitchRow({
                    title: _('Allow stacking with mouse'),
                    subtitle: _('Drag a window over another to stack them'),
                    active: ext.get_stacking_with_mouse(),
                });
                row.connect('notify::active', row => {
                    ext.set_stacking_with_mouse(row.active);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SwitchRow({
                    title: _('Auto-dissolve stacks with a single window'),
                    subtitle: _('Remove the tab bar once only one window is left in a stack'),
                    active: ext.get_dissolve_single_window_stacks(),
                });
                row.connect('notify::active', row => {
                    ext.set_dissolve_single_window_stacks(row.active);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SpinRow({
                    title: _('Max window width'),
                    subtitle: _('0 to disable'),
                    adjustment: new Gtk.Adjustment({
                        lower: 0,
                        upper: 9999,
                        value: ext.get_max_window_width(),
                        step_increment: 1,
                        page_increment: 100,
                    }),
                    numeric: true,
                    digits: 0,
                    snap_to_ticks: true,
                });
                row.connect('notify::value', row => {
                    const value = row.value;
                    ext.set_max_window_width(value);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SwitchRow({
                    title: _('Snap floating windows to grid'),
                    subtitle: _('Move windows in discrete steps'),
                    active: ext.get_snap_to_grid(),
                });
                row.connect('notify::active', row => {
                    ext.set_snap_to_grid(row.active);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SwitchRow({
                    title: _("Reset untiled window's position"),
                    subtitle: _('Restore previous position if tiling is disabled'),
                    active: ext.get_untile_reset_windows(),
                });
                row.connect('notify::active', row => {
                    ext.set_untile_reset_windows(row.active);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.ComboRow({
                    title: _('Log level'),
                    subtitle: _('For developers'),
                    model: Gtk.StringList.new(
                        Object.values(LogLevel)
                            .filter((level): level is LogLevel => typeof level === 'number')
                            .map(translate_log_level),
                    ),
                    selected: ext.get_log_level(),
                });
                row.connect('notify::selected', row => {
                    // oxlint-disable-next-line typescript/no-unsafe-enum-assignment
                    ext.set_log_level(row.selected);
                    Settings.sync();
                });
                group.add(row);
            }
        }

        {
            const group = new Adw.PreferencesGroup({ title: _('Gaps') });
            page.add(group);

            {
                const row = new Adw.SpinRow({
                    title: _('Inner gap'),
                    subtitle: _('Gap between tiled windows'),
                    adjustment: new Gtk.Adjustment({
                        lower: 0,
                        upper: 99,
                        value: ext.get_gap_inner(),
                        step_increment: 1,
                        page_increment: 4,
                    }),
                    numeric: true,
                    digits: 0,
                    snap_to_ticks: true,
                });
                row.connect('notify::value', row => {
                    const value = row.value;
                    ext.set_gap_inner(value);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SpinRow({
                    title: _('Outer gap'),
                    subtitle: _('Gap around the monitor edge'),
                    adjustment: new Gtk.Adjustment({
                        lower: 0,
                        upper: 99,
                        value: ext.get_gap_outer(),
                        step_increment: 1,
                        page_increment: 4,
                    }),
                    numeric: true,
                    digits: 0,
                    snap_to_ticks: true,
                });
                row.connect('notify::value', row => {
                    const value = row.value;
                    ext.set_gap_outer(value);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SpinRow({
                    title: 'Tab bar gap',
                    subtitle: 'Gap between a tab bar and its window',
                    adjustment: new Gtk.Adjustment({
                        lower: 0,
                        upper: 99,
                        value: ext.get_tab_bar_gap(),
                        step_increment: 1,
                        page_increment: 4,
                    }),
                    numeric: true,
                    digits: 0,
                    snap_to_ticks: true,
                });
                row.connect('notify::value', row => {
                    ext.set_tab_bar_gap(row.value);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SwitchRow({
                    title: _('Smart gaps'),
                    subtitle: _('Remove outer gap when only one window'),
                    active: ext.get_smart_gaps(),
                });
                row.connect('notify::active', row => {
                    ext.set_smart_gaps(row.active);
                    Settings.sync();
                });
                group.add(row);
            }
        }

        {
            const group = new Adw.PreferencesGroup({
                title: 'Tab bar',
                description: 'Sizes are in size units, like the gaps',
            });
            page.add(group);

            group.add(
                unit_row('Height', 'Height of the tab bar', 6, 20, ext.get_tab_bar_height(), value =>
                    ext.set_tab_bar_height(value),
                ),
            );
        }

        {
            const group = new Adw.PreferencesGroup({ title: _('Mouse cursor') });
            page.add(group);

            {
                const row = new Adw.SwitchRow({
                    title: _('Mouse cursor follows active window'),
                    subtitle: _('Automatically moves your mouse when switching windows'),
                    active: ext.get_mouse_cursor_follows_active_window(),
                });
                row.connect('notify::active', row => {
                    ext.set_mouse_cursor_follows_active_window(row.active);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.ComboRow({
                    title: _('Mouse cursor focus position'),
                    subtitle: _('Controls where the mouse moves if the above is enabled'),
                    model: Gtk.StringList.new(Object.values(FocusPosition).map(translate_focus_position)),
                    selected: ext.get_mouse_cursor_focus_location(),
                });
                row.connect('notify::selected', row => {
                    ext.set_mouse_cursor_focus_location(row.selected);
                    Settings.sync();
                });
                group.add(row);
            }
        }

        {
            const group = new Adw.PreferencesGroup({
                title: _('Oversized windows'),
                description: _('Some windows take too much space to be comfortably tiled.'),
            });
            page.add(group);

            {
                const row = new Adw.SpinRow({
                    title: _('Oversized window width'),
                    subtitle: _('0 to disable'),
                    adjustment: new Gtk.Adjustment({
                        lower: 0,
                        upper: 9999,
                        value: ext.get_oversized_window_width(),
                        step_increment: 1,
                        page_increment: 100,
                    }),
                    numeric: true,
                    digits: 0,
                    snap_to_ticks: true,
                });
                row.connect('notify::value', row => {
                    const value = row.value;
                    ext.set_oversized_window_width(value);
                    Settings.sync();
                });
                group.add(row);
            }

            {
                const row = new Adw.SpinRow({
                    title: _('Oversized window height'),
                    subtitle: _('0 to disable'),
                    adjustment: new Gtk.Adjustment({
                        lower: 0,
                        upper: 9999,
                        value: ext.get_oversized_window_height(),
                        step_increment: 1,
                        page_increment: 100,
                    }),
                    numeric: true,
                    digits: 0,
                    snap_to_ticks: true,
                });
                row.connect('notify::value', row => {
                    const value = row.value;
                    ext.set_oversized_window_height(value);
                    Settings.sync();
                });
                group.add(row);
            }
        }

        return Promise.resolve();
    }
}

function translate_log_level(level: LogLevel): string {
    switch (level) {
        case LogLevel.OFF:
            return pgettext('Log level', 'OFF');
        case LogLevel.ERROR:
            return pgettext('Log level', 'ERROR');
        case LogLevel.WARN:
            return pgettext('Log level', 'WARN');
        case LogLevel.INFO:
            return pgettext('Log level', 'INFO');
        case LogLevel.DEBUG:
            return pgettext('Log level', 'DEBUG');
    }
}

function translate_focus_position(position: FocusPosition): string {
    switch (position) {
        case FocusPosition.TopLeft:
            return pgettext('Focus position', 'Top Left');
        case FocusPosition.TopRight:
            return pgettext('Focus position', 'Top Right');
        case FocusPosition.BottomLeft:
            return pgettext('Focus position', 'Bottom Left');
        case FocusPosition.BottomRight:
            return pgettext('Focus position', 'Bottom Right');
        case FocusPosition.Center:
            return pgettext('Focus position', 'Center');
    }
}
