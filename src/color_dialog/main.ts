#!@GJS@ -m

import { gettext as _, bindtextdomain, textdomain } from 'gettext';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

import { get_current_path } from '../paths.js';
import { ExtensionSettings } from '../settings.js';

const GETTEXT_DOMAIN = 'shatter-shell@adilhanney.com';
bindtextdomain(GETTEXT_DOMAIN, `${get_current_path()}/../locale`);
textdomain(GETTEXT_DOMAIN);

// We have to use the legacy `imports` syntax instead of EMCAScript: https://github.com/GNOME/gjs/blob/master/doc/Format.md
// oxlint-disable-next-line no-extend-native
String.prototype.format = imports.format.format;

const FALLBACK_COLOR = 'rgba(53, 132, 228, 1)'; // adwaita blue

/**
 * Launch a Gtk.ColorDialog. And then save the color RGBA/alpha values in GSettings of shatter-shell.
 * Using the settings.connect('changed') mechanism, the extension is able to listen to when the color changes in realtime.
 */
function launch_color_dialog(application: Gtk.Application) {
    const settings = new ExtensionSettings();

    const win = new Gtk.ApplicationWindow({
        application,
        title: _('Pick a color'),
        modal: true,
        visible: false,
    });

    const rgba = new Gdk.RGBA();
    // oxlint-disable-next-line no-unused-expressions
    rgba.parse(settings.get_hint_color()) || rgba.parse(FALLBACK_COLOR);

    const color_dialog = new Gtk.ColorDialog({
        title: _('Pick a color'),
        with_alpha: true,
    });

    color_dialog.choose_rgba(win, rgba, null, (_, result) => {
        try {
            const rgba = color_dialog.choose_rgba_finish(result);
            settings.set_hint_color(rgba.to_string());
            Gio.Settings.sync();
        } catch {
            /* Dialog dismissed by user */
        }
        win.close();
        application.quit();
    });
}

function main() {
    const application = new Gtk.Application({
        application_id: 'org.gnome.shell.extensions.shatter-shell.color-dialog',
    });
    application.connect('activate', () => launch_color_dialog(application));
    return application.run(null);
}

main();
