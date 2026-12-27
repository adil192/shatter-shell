import { gettext as _ } from 'gettext';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

import { get_current_path } from '../paths.js';
import { extSettings } from '../settings.js';

const escape = (text: string) => GLib.markup_escape_text(text, -1);

export class WelcomePage extends Gtk.Box {
    static {
        GObject.registerClass(
            {
                Signals: { quit: {} },
            },
            this,
        );
    }

    declare logs;
    declare setup_button;
    declare skip_button;
    declare close_button;

    declare confirming_skip;

    constructor() {
        super({
            orientation: Gtk.Orientation.VERTICAL,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
            spacing: 4,
        });

        this.append(
            new Gtk.Label({
                label: `<span size="xx-large">${escape(_('Welcome to Shatter Shell'))}</span>`,
                use_markup: true,
                margin_bottom: 16,
            }),
        );

        this.append(
            new Gtk.Label({
                label: _(
                    "For full functionality of Shatter Shell, some of your system's default keybindings need updating.",
                ),
                justify: Gtk.Justification.CENTER,
            }),
        );
        this.append(
            new Gtk.Label({
                label: _('Click the button below to complete setup.'),
                justify: Gtk.Justification.CENTER,
                margin_bottom: 16,
            }),
        );

        this.logs = new Gtk.Label({
            wrap: true,
        });
        this.logs.add_css_class('monospace');
        this.append(this.logs);

        const buttons_box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            halign: Gtk.Align.CENTER,
            hexpand: false,
            spacing: 4,
        });
        this.append(buttons_box);

        this.setup_button = new Gtk.Button();
        this.setup_button.label = _('Setup keyboard shortcuts (recommended)');
        this.setup_button.add_css_class('suggested-action');
        this.setup_button.add_css_class('pill');
        this.setup_button.connect('clicked', () => this._setupKeybindings());
        buttons_box.append(this.setup_button);

        this.confirming_skip = false;
        this.skip_button = new Gtk.Button();
        this.skip_button.label = _('No thanks');
        this.skip_button.add_css_class('pill');
        this.skip_button.add_css_class('flat');
        this.skip_button.connect('clicked', () => this._skip());
        buttons_box.append(this.skip_button);

        this.close_button = new Gtk.Button();
        this.close_button.visible = false;
        this.close_button.label = _('Close');
        this.close_button.add_css_class('suggested-action');
        this.close_button.add_css_class('pill');
        this.close_button.connect(
            'clicked',
            // @ts-expect-error `emit` uses Gtk.Box.SignalSignatures type instead of ours
            () => this.emit('quit'),
        );
        buttons_box.append(this.close_button);
    }

    _setupKeybindings() {
        console.log('Setting up keybindings...');

        const errors: unknown[] = [];

        const set = (settings: Gio.Settings, key: string, value: GLib.Variant) => {
            const success = settings.set_value(key, value);
            if (!success) {
                // Errors are not translated because I can't debug non-english messages in bug reports.
                errors.push(`Warning: Failed to set ${settings.schema_id} ${key} to ${value.print(false)}.`);
            }
        };

        const applyOverrides = (filename: string, groups: string[]) => {
            try {
                const file = new GLib.KeyFile();
                file.load_from_file(`${get_current_path()}/keybinding-overrides/${filename}`, GLib.KeyFileFlags.NONE);

                for (const group of groups) {
                    const schema = Gio.SettingsSchemaSource.get_default()?.lookup(group, true);
                    if (!schema) throw new Error(`Schema ${group} not found.`);
                    const settings = new Gio.Settings({ settings_schema: schema });

                    for (const key of file.get_keys(group)[0]) {
                        if (!schema.has_key(key)) throw new Error(`Schema ${group} has no key ${key}.`);
                        const type = schema.get_key(key).get_value_type();
                        const text = file.get_value(group, key); // raw GVariant text, e.g. "['<Super>q']"
                        const value = GLib.Variant.parse(type, text, null, null);
                        set(settings, key, value);
                    }
                }
            } catch (e) {
                errors.push(e);
                console.error(e);
            }
        };

        applyOverrides('50_org.gnome.desktop.wm.keybindings.shatter-shell.gschema.override', [
            'org.gnome.desktop.wm.keybindings',
        ]);
        applyOverrides('50_org.gnome.mutter.shatter-shell.gschema.override', ['org.gnome.mutter.keybindings']);
        applyOverrides('50_org.gnome.mutter.wayland.shatter-shell.gschema.override', [
            'org.gnome.mutter.wayland.keybindings',
        ]);
        applyOverrides('50_org.gnome.settings-daemon.plugins.media-keys.shatter-shell.gschema.override', [
            'org.gnome.settings-daemon.plugins.media-keys',
        ]);
        applyOverrides('50_org.gnome.shell.shatter-shell.gschema.override', ['org.gnome.shell.keybindings']);

        if (errors.length) {
            let label = `<span size="x-large">${escape(_('Error'))}</span>

${escape(_('Something went wrong. Please try again or make a bug report with the following logs:'))}
`;
            for (const error of errors) {
                label += escape(error + '') + '\n';
            }
            this.logs.label = label;
            this.logs.add_css_class('monospace');
            this.logs.justify = Gtk.Justification.LEFT;
            this.logs.use_markup = true;
            this.logs.selectable = true;

            this.setup_button.visible = true;
            this.skip_button.visible = true;
            this.close_button.visible = false;
        } else {
            this.logs.label = `<span size="x-large">${escape(_('Success!'))}</span>

${escape(_('View available keyboard shortcuts in the other tabs,\nor click below to close this dialog.'))}
`;
            this.logs.remove_css_class('monospace');
            this.logs.justify = Gtk.Justification.CENTER;
            this.logs.use_markup = true;
            this.logs.selectable = false;

            this.setup_button.visible = false;
            this.skip_button.visible = false;
            this.close_button.visible = true;

            extSettings.set_boolean('need-overrides-setup', false);
        }
    }

    _skip() {
        if (!this.confirming_skip) {
            this.skip_button.label = _('Some keybindings will conflict. Confirm skip?');
            this.confirming_skip = true;
            return;
        }

        extSettings.set_boolean('need-overrides-setup', false);
        // @ts-expect-error `emit` uses Gtk.Box.SignalSignatures type instead of ours
        this.emit('quit');
    }
}
