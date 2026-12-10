import Clutter from 'gi://Clutter';
import St from 'gi://St';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';

export class AddExceptionDialog {
    dialog: ModalDialog.ModalDialog = new ModalDialog.ModalDialog({
        styleClass: 'shatter-shell-search modal-dialog',
        destroyOnClose: false,
        shellReactive: true,
    });

    constructor(cancel: () => void, this_app: () => void, current_window: () => void, on_close: () => void) {
        const title = St.Label.new(_('Add Floating Window Exception'));
        title.set_x_align(Clutter.ActorAlign.CENTER);
        title.set_style('font-weight: bold');

        const desc = St.Label.new(_('Float the selected window or all windows from the application.'));
        desc.set_x_align(Clutter.ActorAlign.CENTER);

        const l = this.dialog.contentLayout;

        l.add_child(title);
        l.add_child(desc);

        const mon_geom = global.display.get_monitor_geometry(global.display.get_current_monitor());
        this.dialog.contentLayout.width = Math.max(mon_geom.width / 4, 640);

        this.dialog.addButton({
            label: _('Cancel'),
            action: () => {
                this.close();
                cancel();
                on_close();
            },
            key: Clutter.KEY_Escape,
        });

        this.dialog.addButton({
            label: _("This App's Windows"),
            action: () => {
                this.close();
                this_app();
                on_close();
            },
        });

        this.dialog.addButton({
            label: _('Current Window Only'),
            action: () => {
                this.close();
                current_window();
                on_close();
            },
        });
    }

    close() {
        this.dialog.close();
    }

    open() {
        this.dialog.open();
    }
}
