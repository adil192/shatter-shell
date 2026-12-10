#!@GJS@ -m

import { gettext as _, bindtextdomain, textdomain } from 'gettext';
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

import * as Config from '../../gnome/settings/config.js';
import { DEFAULT_FLOAT_RULES } from '../../gnome/settings/default_float_rules.js';
import { get_current_path } from '../../paths.js';

const GETTEXT_DOMAIN = 'shatter-shell@adilhanney.com';
bindtextdomain(GETTEXT_DOMAIN, `${get_current_path()}/../locale`);
textdomain(GETTEXT_DOMAIN);

// We have to use the legacy `imports` syntax instead of EMCAScript: https://github.com/GNOME/gjs/blob/master/doc/Format.md
// oxlint-disable-next-line no-extend-native
String.prototype.format = imports.format.format;

const WM_CLASS_ID = 'org.gnome.shell.extensions.shatter-shell.exceptions';

interface SelectWindow {
    tag: 'select';
}

interface SwitchPage {
    tag: 'switch-page';
    page: 'main' | 'exceptions';
}

interface ToggleException {
    tag: 'toggle-exception';
    wmclass: string | undefined;
    wmtitle: string | undefined;
    enable: boolean;
}

interface RemoveException {
    tag: 'remove-exception';
    wmclass: string | undefined;
    wmtitle: string | undefined;
}

type Event = SelectWindow | SwitchPage | ToggleException | RemoveException;

function new_system_exceptions_button(): Adw.ActionRow {
    const row = new Adw.ActionRow({
        title: _('System Exceptions'),
        subtitle: _('Updated based on validated user reports.'),
        activatable: true,
    });

    const icon = new Gtk.Image({
        icon_name: 'go-next-symbolic',
    });
    row.add_suffix(icon);

    return row;
}

// oxfmt-ignore
const MainPage = GObject.registerClass(class MainPage extends Adw.NavigationPage {
    private readonly preferencesGroup;
    private readonly callback;

    constructor(callback: (event: Event) => void) {
        super({
            title: _('Floating Window Exceptions'),
        });
        this.callback = callback;

        const toolbarView = new Adw.ToolbarView({});
        toolbarView.add_top_bar(new Adw.HeaderBar());
        this.child = toolbarView;

        const preferencesPage = new Adw.PreferencesPage({
            description: _('Matching windows will not be tiled by Shatter Shell.'),
            description_centered: true,
        });
        toolbarView.content = preferencesPage;

        const selectGroup = new Adw.PreferencesGroup({
            description: _('Add an exception by selecting a currently open window.'),
        });
        preferencesPage.add(selectGroup);

        const selectButton = new Adw.ButtonRow({
            start_icon_name: 'list-add-symbolic',
            title: _('New exception'),
        });
        selectButton.connect('activated', () => callback({ tag: 'select' }));
        selectGroup.add(selectButton);

        this.preferencesGroup = new Adw.PreferencesGroup({
            description: _('Your floating window exceptions'),
        });
        preferencesPage.add(this.preferencesGroup);

        const system_exceptions_button = new_system_exceptions_button();
        system_exceptions_button.connect('activated', () => callback({ tag: 'switch-page', page: 'exceptions' }));
        this.preferencesGroup.add(system_exceptions_button);
    }

    add_rule(wmclass: string | undefined, wmtitle: string | undefined) {
        const row = new Adw.ActionRow({
            title: _('App: %s').format(wmclass ?? '*'),
            subtitle: _('Window: %s').format(wmtitle ?? '*'),
            activatable: false,
        });
        this.preferencesGroup.add(row);

        const button = new Gtk.Button({
            icon_name: 'user-trash-symbolic',
            valign: Gtk.Align.CENTER,
        });
        button.connect('clicked', () => {
            this.preferencesGroup.remove(row);
            this.callback({ tag: 'remove-exception', wmclass, wmtitle });
        });
        row.add_suffix(button);
    }
});

// oxfmt-ignore
const ExceptionsPage = GObject.registerClass(class ExceptionsPage extends Adw.NavigationPage {
    private readonly preferencesGroup;
    private readonly callback;

    constructor(callback: (event: Event) => void) {
        super({
            title: _('System Exceptions'),
        });
        this.callback = callback;

        const toolbarView = new Adw.ToolbarView({});
        toolbarView.add_top_bar(new Adw.HeaderBar());
        this.child = toolbarView;

        const preferencesPage = new Adw.PreferencesPage({
            description: _('Exceptions built into the extension,\nupdated based on validated user reports.'),
            description_centered: true,
        });
        toolbarView.content = preferencesPage;

        this.preferencesGroup = new Adw.PreferencesGroup();
        preferencesPage.add(this.preferencesGroup);
    }

    add_rule(wmclass: string | undefined, wmtitle: string | undefined, enabled: boolean) {
        const row = new Adw.SwitchRow({
            title: _('App: %s').format(wmclass ?? '*'),
            subtitle: _('Window: %s').format(wmtitle ?? '*'),
            active: enabled,
        });
        row.connect('notify::active', () => {
            this.callback({ tag: 'toggle-exception', wmclass, wmtitle, enable: row.active });
        });
        this.preferencesGroup.add(row);
    }
});

class App {
    readonly nav;
    readonly main_page;
    readonly exceptions_page;

    constructor(
        private readonly application: Adw.Application,
        readonly config: Config.Config,
    ) {
        this.main_page = new MainPage(this.event_handler.bind(this));
        this.exceptions_page = new ExceptionsPage(this.event_handler.bind(this));

        this.nav = new Adw.NavigationView();
        this.nav.add(this.main_page);
        this.nav.add(this.exceptions_page);

        const win = new Adw.ApplicationWindow({
            application,
            title: _('Floating Window Exceptions'),
            modal: true,
            default_width: 550,
            default_height: 700,
            content: this.nav,
        });

        for (const value of DEFAULT_FLOAT_RULES.values()) {
            const wmtitle = value.title;
            const wmclass = value.class;

            const disabled = this.config.rule_disabled({ class: wmclass, title: wmtitle });
            this.exceptions_page.add_rule(wmclass, wmtitle, !disabled);
        }

        for (const value of Array.from(this.config.float)) {
            const wmtitle = value.title;
            const wmclass = value.class;
            if (!(value.disabled ?? false)) this.main_page.add_rule(wmclass, wmtitle);
        }

        win.present();
    }

    event_handler(event: Event) {
        switch (event.tag) {
            case 'select':
                println('SELECT');
                this.application.quit();
                break;

            case 'switch-page':
                switch (event.page) {
                    case 'main':
                        this.nav.pop();
                        break;
                    case 'exceptions':
                        this.nav.push(this.exceptions_page);
                        break;
                }

                break;

            case 'toggle-exception':
                log(`toggling exception ${event.enable}`);
                this.config.toggle_system_exception(event.wmclass, event.wmtitle, !event.enable);
                println('MODIFIED');
                break;

            case 'remove-exception':
                log(`removing exception`);
                this.config.remove_user_exception(event.wmclass, event.wmtitle);
                println('MODIFIED');
                break;
        }
    }
}

/** We'll use stdout for printing events for the shell to handle */
const STDOUT = new Gio.DataOutputStream({
    base_stream: new GioUnix.OutputStream({ fd: 1 }),
});

/** Utility function for printing a message to stdout with an added newline */
function println(message: string) {
    STDOUT.put_string(message + '\n', null);
}

/** Initialize GTK and start the application */
async function main() {
    const config = new Config.Config();
    await config.reload();

    const application = new Adw.Application({
        application_id: WM_CLASS_ID,
    });
    application.connect('activate', () => new App(application, config));
    return application.runAsync([]);
}

await main();
