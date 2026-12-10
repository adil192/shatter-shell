import { gettext as _ } from 'gettext';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

import { LabelledShortcutLabel } from './shortcut_label.js';

const escape = (text: string) => GLib.markup_escape_text(text, -1);

// oxfmt-ignore
export const AdjustmentModePage = GObject.registerClass(class AdjustmentModePage extends Gtk.Box {
    constructor() {
        super({
            orientation: Gtk.Orientation.VERTICAL,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
        });
        this.append(new Gtk.Label({
            label: _('Activate additional keyboard control over the currently-focused window.'),
            wrap: true,
        }));
        this.append(new Gtk.Label({
            label: _('Adjustment mode changes slightly based on whether the window is tiled.'),
            wrap: true,
        }));

        const box = new Gtk.Box({
            homogeneous: true,
            margin_top: 32,
            spacing: 32,
        });
        box.append(new _AdjustmentModeFloating());
        box.append(new _AdjustmentModeTiled());
        this.append(box);
    }
});

// oxfmt-ignore
const _AdjustmentModeFloating = GObject.registerClass(class _AdjustmentModeFloating extends Gtk.Box {
    constructor() {
        super({
            orientation: Gtk.Orientation.VERTICAL,
            hexpand: true,
        });

        this.append(new Gtk.Label({
            label: `<span size="x-large">${escape(_('Floating windows'))}</span>`,
            use_markup: true,
        }));
        this.append(new Gtk.Label({
            label: _('An overlay will be displayed showing the\nfuture location and size of your window.'),
            justify: Gtk.Justification.CENTER,
            margin_bottom: 24,
        }));

        const add_shortcut = (...args: unknown[]) => this.append(new LabelledShortcutLabel(...args));

        add_shortcut(
            [_('Super'), _('Enter')],
            _('Enter adjustment mode'),
        );
        add_shortcut(
            ['↑↓←→'],
            _('Move the overlay'),
        );
        add_shortcut(
            [_('Shift'), '↑↓←→'],
            _('Resize the overlay'),
        );
        add_shortcut(
            [_('Ctrl'), '↑↓←→'],
            _('Select another window'),
        );
        add_shortcut(
            [_('Enter')],
            _('Apply changes'),
        );
        add_shortcut(
            [_('Esc')],
            _('Cancel changes'),
        );
    }
});

// oxfmt-ignore
const _AdjustmentModeTiled = GObject.registerClass(class _AdjustmentModeTiled extends Gtk.Box {
    constructor() {
        super({
            orientation: Gtk.Orientation.VERTICAL,
            hexpand: true,
        });

        this.append(new Gtk.Label({
            label: `<span size="x-large">${escape(_('Tiled windows'))}</span>`,
            use_markup: true,
        }));
        this.append(new Gtk.Label({
            label: _('Resizing is performed immediately and\noverlays are only shown when swapping windows.'),
            justify: Gtk.Justification.CENTER,
            margin_bottom: 24,
        }));

        const add_shortcut = (...args: unknown[]) => this.append(new LabelledShortcutLabel(...args));

        add_shortcut(
            [_('Super'), _('Enter')],
            _('Enter adjustment mode'),
        );
        add_shortcut(
            ['↑↓←→'],
            _('Move the window'),
        );
        add_shortcut(
            [_('Ctrl'), '↑↓←→'],
            _('Swap tiled position'),
        );
        add_shortcut(
            [_('Shift'), '↑↓←→'],
            _('Resize the window'),
        );
        add_shortcut(
            ['O'],
            _('Switch tile orientation'),
        );
        add_shortcut(
            ['S'],
            _('Toggle stack'),
        );
        add_shortcut(
            [_('Enter')],
            _('Apply changes'),
        );
        add_shortcut(
            [_('Esc')],
            _('Cancel changes'),
        );
    }
});
