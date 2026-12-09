import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

const escape = (text: string) => GLib.markup_escape_text(text, -1);

/** A shortcut with a title and subtitle. */
export class LabelledShortcutLabel extends Gtk.Box {
    static {
        GObject.registerClass(this);
    }

    constructor(keys: string[], title: string, subtitle?: string) {
        super({
            spacing: 16,
            margin_bottom: 16,
            hexpand: true,
        });

        const shortcut = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            hexpand: false,
        });
        shortcut.set_size_request(184, 40);
        shortcut.append(new ShortcutLabel(keys));
        this.append(shortcut);

        const details = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            halign: Gtk.Align.START,
            hexpand: true,
        });
        this.append(details);

        details.append(
            new Gtk.Label({
                label: `<span size="larger">${escape(title)}</span>`,
                use_markup: true,
                halign: Gtk.Align.START,
                justify: Gtk.Justification.LEFT,
            }),
        );
        if (subtitle != undefined) {
            details.append(
                new Gtk.Label({
                    label: subtitle,
                    halign: Gtk.Align.START,
                    justify: Gtk.Justification.LEFT,
                    wrap: true,
                }),
            );
        }
    }
}

/**
 * A row of keycaps representing a keyboard shortcut.
 * Styling is inherited from {@link Adw.ShortcutLabel}
 */
class ShortcutLabel extends Gtk.Box {
    static {
        GObject.registerClass(this);
    }

    constructor(keys: string[]) {
        super({
            css_name: 'shortcut-label',
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
        });
        for (const key of keys) {
            const keycap = Gtk.Label.new(key);
            keycap.add_css_class('keycap');
            this.append(keycap);
        }
    }
}
