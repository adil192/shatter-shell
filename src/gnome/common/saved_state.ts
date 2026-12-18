import type Meta from 'gi://Meta';

import type { MonitorID, WindowID } from '../../core/common/ids.js';
import type { Fork } from '../../core/tree/fork.js';
import type { Ext } from '../../ext.js';

import * as geom from '../../core/geom.js';
import { type GnomeForestJson } from '../tree/gnome_forest.js';
import { GShatterWindow, type GShatterWindowJson } from '../windows/g_shatter_window.js';
import { Log } from './log.js';

const wom = global.workspace_manager;

export type SavedStateJson = {
    snapped: WindowID[];
    windows: GShatterWindowJson[];
    gnome_forest: GnomeForestJson | undefined;
    displays: [primaryMonitor: MonitorID, monitors: Array<[monitorID: MonitorID, monitorInfo: MonitorInfoJson]>];
};
type MonitorInfoJson = {
    area: geom.MtkRectangleJson;
    ws: geom.MtkRectangleJson;
};

/** The state the extension keeps across a screen lock, which disables it */
export function save_state(ext: Ext): SavedStateJson {
    return {
        snapped: [...ext.gnome_tiling_mode.snapped],
        windows: [...ext.gnome_windows.windows.values()].map(win => win.toJson()),
        gnome_forest: ext.gnome_forest?.toJson(),
        displays: [
            ext.gnome_monitors.displays[0],
            Array.from(ext.gnome_monitors.displays[1].entries()).map(([monitorID, monitorInfo]) => [
                monitorID,
                {
                    area: geom.rectToJson(monitorInfo.area),
                    ws: geom.rectToJson(monitorInfo.ws),
                },
            ]),
        ],
    };
}

/** Restores the kept state into a new `ext`; false if it couldn't */
export function restore_state(ext: Ext, json: SavedStateJson): boolean {
    const all_windows: Meta.Window[] = [];
    for (let i = 0; i < wom.get_n_workspaces(); ++i) {
        const workspace = wom.get_workspace_by_index(i);
        if (workspace) all_windows.push(...workspace.list_windows());
    }
    const by_id = new Map(all_windows.map(window => [window.get_stable_sequence(), window]));

    try {
        // Windows closed while the extension was off are left out
        for (const saved of json.windows) {
            const meta = by_id.get(saved.id);
            if (meta) ext.gnome_windows.windows.set(saved.id, GShatterWindow.fromJson(ext, saved, meta));
        }
        ext.gnome_tiling_mode.snapped = new Set(json.snapped.filter(id => ext.gnome_windows.windows.has(id)));

        const forks = new Map<number, Fork>();
        if (json.gnome_forest) ext.gnome_forest = ext.gnome_auto_tiling.revive(json.gnome_forest, forks);

        // A minimized window goes back to its fork if that fork was revived
        for (const { id, was_attached_to } of json.windows) {
            const win = ext.gnome_windows.windows.get(id);
            const fork = was_attached_to && forks.get(was_attached_to[0]);
            if (!win || !fork) continue;
            const [, at] = was_attached_to;
            const place = typeof at === 'boolean' ? at : (ext.gnome_windows.windows.get(at)?.leaf ?? undefined);
            if (place !== undefined) win.was_attached_to = [fork, place];
        }

        ext.gnome_monitors.displays = [
            json.displays[0],
            new Map(
                json.displays[1].map(([monitorID, { area, ws }]) => [
                    monitorID,
                    {
                        area: geom.rectFromJson(area),
                        ws: geom.rectFromJson(ws),
                    },
                ]),
            ),
        ];

        Log.debug('Restored Ext state successfully');
        return true;
    } catch (error) {
        if (error instanceof Error) Log.debug(error.message);
        Log.debug('Failed to restore Ext state.');
        return false;
    }
}
