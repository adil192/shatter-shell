// oxlint-disable no-await-in-loop

import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Scripting from 'resource:///org/gnome/shell/ui/scripting.js';

import { LogLevel } from './utils/log_level.js';
import { AnimateWindows, ExtensionSettings } from './utils/settings.js';

export async function run() {
    await Scripting.disableHelperAutoExit();

    Main.overview.hide();
    await Scripting.waitLeisure();

    await Scripting.createTestWindow({ width: 101, height: 200 });
    await Scripting.createTestWindow({ width: 102, height: 200 });
    await Scripting.waitTestWindows();
    await Scripting.waitLeisure();

    const windows = global.display
        .get_tab_list(Meta.TabList.NORMAL, null)
        .filter(window => window.title !== 'Shatter Shell Shortcuts');
    if (windows.length !== 2) throw new Error(`Expected 2 test windows, found ${windows.length}`);

    let slept = 0;
    while (slept < 1000) {
        if (windows.every(window => !window.get_frame_rect().is_empty())) break;
        slept += 50;
        await Scripting.sleep(50);
        await Scripting.waitLeisure();
    }
    console.log(`shatter-shell: Waited ${slept}ms for windows to initialize.`);

    for (const window of windows) {
        console.log(`${window.title}: ${window.get_frame_rect().width}x${window.get_frame_rect().height}`);
    }

    const settings = new ExtensionSettings();
    settings.set_tile_by_default(true);
    settings.set_gap_inner(0);
    settings.set_gap_outer(0);
    settings.set_smart_gaps(false);
    settings.set_animate_windows(AnimateWindows.OFF);
    settings.set_log_level(LogLevel.DEBUG);
    await Scripting.waitLeisure();
    await Scripting.sleep(1000);
    await Scripting.waitLeisure();

    const [left, right] = windows.map(window => window.get_frame_rect()).sort((a, b) => a.x - b.x);
    if (!left || !right) throw new Error('Something impossible happened ;)');

    // Check windows are now tiled side by side...
    // (Tiled on a 1280x720 virtual monitor.)
    if (
        left.x !== 0
        || left.y !== 32
        || left.width !== 640
        || left.height !== 688
        || right.x !== 640
        || right.y !== 32
        || right.width !== 640
        || right.height !== 688
    ) {
        throw new Error(`Unexpected window placement:
left: ${left.x},${left.y}; ${left.width}x${left.height}.
right: ${right.x},${right.y}; ${right.width}x${right.height}.
windows: ${windows.map(window =>
            JSON.stringify({
                maximized: window.is_maximized(),
                minimized: window.minimized,
                fullscreen: window.fullscreen,
                title: window.title,
                wm_class: window.wm_class,
                allows_resize: window.allows_resize(),
            }),
        )}
`);
    }
}
