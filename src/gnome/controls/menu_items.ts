/** Items of the panel's menu that take a value: a number to type or step, and a switch */

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import { PopupMenuItem, PopupSwitchMenuItem } from 'resource:///org/gnome/shell/ui/popupMenu.js';

function clamp(input: number, min = 0, max = 128): number {
    return Math.min(Math.max(min, input), max);
}

export function number_entry(
    label: string,
    valueOrOptions: number | { value: number; min: number; max: number },
    callback: (a: number) => void,
) {
    let value: number, min: number, max: number;
    if (typeof valueOrOptions === 'number') value = valueOrOptions;
    else ({ value, min, max } = valueOrOptions);

    const entry = new St.Entry({
        text: String(value),
        input_purpose: Clutter.InputContentPurpose.NUMBER,
        x_align: Clutter.ActorAlign.CENTER,
        x_expand: false,
    });

    entry.set_style('width: 5em');
    entry.connect('button-release-event', () => {
        return true;
    });

    const text = entry.clutter_text;
    text.set_max_length(2);

    entry.connect('key-release-event', (_, event) => {
        const symbol = event.get_key_symbol();

        const number: number | null =
            symbol == 65293 // enter key
                ? parse_number(text.text)
                : symbol == 65361 // left key
                  ? clamp(parse_number(text.text) - 1, min, max)
                  : symbol == 65363 // right key
                    ? clamp(parse_number(text.text) + 1, min, max)
                    : null;

        if (number !== null) {
            text.set_text(String(number));
        }
    });

    entry.set_primary_icon(new St.Icon({ icon_name: 'value-decrease', icon_size: 16 }));
    entry.connect('primary-icon-clicked', () => {
        text.set_text(String(clamp(parseInt(text.get_text()) - 1, min, max)));
    });

    entry.set_secondary_icon(new St.Icon({ icon_name: 'value-increase', icon_size: 16 }));
    entry.connect('secondary-icon-clicked', () => {
        text.set_text(String(clamp(parseInt(text.get_text()) + 1, min, max)));
    });

    text.connect('text-changed', () => {
        const input: string = text.get_text();
        let parsed = parseInt(input);

        if (isNaN(parsed)) {
            text.set_text(input.substr(0, input.length - 1));
            parsed = 0;
        }

        callback(parsed);
    });

    const item = new PopupMenuItem(label);
    item.label.get_clutter_text().set_x_expand(true);
    item.label.set_y_align(Clutter.ActorAlign.CENTER);
    item.add_child(entry);

    return item;
}

function parse_number(text: string): number {
    let number = parseInt(text, 10);
    if (isNaN(number)) {
        number = 0;
    }

    return number;
}

export function toggle(desc: string, active: boolean, connect: (toggle: PopupSwitchMenuItem, state: boolean) => void) {
    const toggle = new PopupSwitchMenuItem(desc, active);

    toggle.label.set_y_align(Clutter.ActorAlign.CENTER);

    toggle.connect('toggled', (_, state: boolean) => {
        connect(toggle, state);
        return true;
    });

    return toggle;
}
