// oxlint-disable no-await-in-loop

import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import { PopupBaseMenuItem, PopupMenu } from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';

/**
 * Tests that the extension's preferences dialog is loaded successfully.
 *
 * This test prevents us accidentally importing GNOME Shell libraries in Preferences:
 * https://gjs.guide/extensions/review-guidelines/review-guidelines.html#do-not-import-gtk-libraries-in-gnome-shell.
 */
export async function run() {
    await Scripting.disableHelperAutoExit();

    Main.overview.hide();
    await Scripting.waitLeisure();

    const panel_button = Main.panel.statusArea['shatter-shell'];
    if (!(panel_button instanceof PanelMenu.Button))
        throw new Error(`Shatter Shell panel button not found: ${typeof panel_button}`);
    const menu = panel_button.menu;
    if (!(menu instanceof PopupMenu)) throw new Error(`Unexpected dummy menu: ${typeof menu}`);

    menu.open();
    await Scripting.waitLeisure();

    const more_settings = menu
        ._getMenuItems()
        .find(item => item instanceof PopupBaseMenuItem && item.name == 'shatter-shell-menu-more-settings');
    if (!(more_settings instanceof PopupBaseMenuItem))
        throw new Error(`Could not find "More settings" menu item: ${typeof more_settings}`);

    more_settings.emit('activate', null);
    await Scripting.waitLeisure();

    // Wait for the dialog to open.
    let dialog: Meta.Window | undefined;
    let slept = 0;
    do {
        dialog = global.display.list_all_windows().find(window => window.title == 'Shatter Shell');
        if (dialog) break;

        slept += 50;
        await Scripting.sleep(50);
        await Scripting.waitLeisure();
    } while (!dialog && slept <= 1000);
    console.log(`shatter-shell: Waited ${slept}ms for the prefs dialog.`);
    if (!dialog) throw new Error('Could not find the prefs dialog.');

    let min_client_height: number = 0;
    let min_frame_height: number = 0;
    slept = 0;
    do {
        slept += 50;
        await Scripting.sleep(50);
        await Scripting.waitLeisure();

        let known: boolean;
        [known, , min_client_height] = dialog.get_min_size();
        console.log(`shatter-shell: known=${known} height=${min_client_height}`);
        if (!known || min_client_height <= 250) continue;

        min_frame_height = dialog.client_rect_to_frame_rect(Mtk.Rectangle.new(0, 0, 1, min_client_height)).height;
    } while (slept <= 1000 && min_frame_height == 0);

    // We set the min height in `fillPreferencesWindow`.
    // If a forbidden import was used, `fillPreferencesWindow` will not get called.
    if (min_frame_height !== 369) {
        const frame = dialog.get_frame_rect();
        throw new Error(
            `Prefs dialog has not been setup.
Min client height = ${min_client_height}.
Min frame height = ${min_frame_height}.
frame = ${frame.x},${frame.y}; ${frame.width}x${frame.height}.
Waited for ${slept}ms.
Check the logs for errors!`,
        );
    }
}
