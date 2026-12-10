import { gettext as _ } from 'gettext';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

import { LabelledShortcutLabel } from './shortcut_label.js';

// oxfmt-ignore
export const WorkspacesAndDisplaysPage = GObject.registerClass(class WorkspacesAndDisplaysPage extends Gtk.Box {
    constructor() {
        super({
            orientation: Gtk.Orientation.VERTICAL,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
        });

        const add_shortcut = (...args: unknown[]) => this.append(new LabelledShortcutLabel(...args));

        add_shortcut(
            [_('Ctrl'), _('Alt'), '←→'],
            _('Navigate between workspaces'),
            _('Switch to the previous/next workspace'),
        );
        add_shortcut(
            [_('Super'), _('Home/End')],
            _('First/last workspace'),
            _('Switch to first/last workspace'),
        );
        add_shortcut(
            [_('Ctrl'), _('Shift'), _('Alt'), '←→'],
            _('Move window between workspaces'),
            _('Move active window to previous/next workspace'),
        );
        add_shortcut(
            [_('Super'), _('Shift'), '↑↓←→'],
            _('Move window between displays'),
            _('Move active window to another monitor'),
        );
        add_shortcut(
            [_('Super'), _('Esc')],
            _('Lock the screen'),
            _('(Or use Super L)'),
        );
    }
});
