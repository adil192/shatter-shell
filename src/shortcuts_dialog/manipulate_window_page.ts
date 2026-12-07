import { gettext as _ } from 'gettext';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

import { LabelledShortcutLabel } from './shortcut_label.js';

// oxfmt-ignore
export const ManipulateWindowPage = GObject.registerClass(class ManipulateWindowPage extends Gtk.Box {
    constructor() {
        super({
            orientation: Gtk.Orientation.VERTICAL,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
        });

        const add_shortcut = (...args: unknown[]) => this.append(new LabelledShortcutLabel(...args));

        add_shortcut(
            [_('Super'), 'Y'],
            _('Toggle tiling'),
            _('Automatically arranges your windows'),
        );
        add_shortcut(
            [_('Super'), 'G'],
            _('Toggle tiling for a window'),
            _('Exclude/include window in tiling layout'),
        );
        add_shortcut(
            [_('Super'), 'S'],
            _('Toggle stacking'),
            _('Stack windows on top of each other'),
        );
        add_shortcut(
            [_('Super'), 'O'],
            _('Change tiling orientation'),
            _('Split windows horizontally or vertically'),
        );
        add_shortcut(
            [_('Super'), 'M'],
            _('Maximize window'),
            _('Toggle window maximization'),
        );
        add_shortcut(
            [_('Super'), 'Q'],
            _('Close window'),
            _('(Or use Alt F4)'),
        );
        add_shortcut(
            [_('Super'), '↑↓←→'],
            _('Switch focus'),
            _('Move focus between windows'),
        );
        add_shortcut(
            [_('Super'), _('Left click drag')],
            _('Move window'),
            _('Drag and drop windows from anywhere'),
        );
        add_shortcut(
            [_('Super'), _('Right click drag')],
            _('Resize window'),
            _('Drag to resize windows from anywhere'),
        );
    }
});
