import Mtk from 'gi://Mtk';

import type { Entity } from '../ecs.js';
import type { Ext } from '../extension.js';
import type { GShatterWindow } from './g_shatter_window.js';

import {
    type SavedDisplays,
    type SavedRect,
    type SavedState,
    type WindowId,
    prune,
    saved_state,
} from '../core/saved_state.js';
import { Tags } from '../tags.js';

const to_saved = (rect: Mtk.Rectangle): SavedRect => [rect.x, rect.y, rect.width, rect.height];
const from_saved = ([x, y, width, height]: SavedRect) => new Mtk.Rectangle({ x, y, width, height });

export function save_state(ext: Ext): SavedState {
    const id_of = (entity: Entity): WindowId => ext.ids.get(entity)!;
    const trees = ext.gnome_forest?.save(id_of) ?? [];

    const tagged = (tag: Tags) =>
        [...ext.windows.iter()].filter(([e]) => ext.contains_tag(e, tag)).map(([e]) => id_of(e));
    const snapped = [...ext.snapped.iter()].filter(([, snapped]) => snapped).map(([e]) => id_of(e));

    const [primary, monitors] = ext.displays;
    const displays: SavedDisplays = [primary, []];
    for (const [id, { area, ws }] of monitors) displays[1].push([id, { area: to_saved(area), ws: to_saved(ws) }]);

    return saved_state(trees, tagged(Tags.Floating), tagged(Tags.ForceTile), snapped, displays);
}

export function restore_state(ext: Ext, state: SavedState) {
    const windows = new Map<WindowId, GShatterWindow>();
    for (const [entity, win] of ext.windows.iter()) {
        const id = ext.ids.get(entity);
        if (id !== null) windows.set(id, win);
    }
    const window_of = (id: WindowId) => windows.get(id) ?? null;

    for (const win of state.floating.map(window_of)) if (win) ext.add_tag(win.entity, Tags.Floating);
    for (const win of state.force_tiled.map(window_of)) if (win) ext.add_tag(win.entity, Tags.ForceTile);
    for (const win of state.snapped.map(window_of)) if (win) ext.snapped.insert(win.entity, true);

    const [primary, monitors] = state.displays;
    ext.displays = [
        primary,
        new Map(monitors.map(([id, { area, ws }]) => [id, { area: from_saved(area), ws: from_saved(ws) }])),
    ];

    const { trees } = prune(state, id => {
        const win = window_of(id);
        return win !== null && !win.meta.minimized && win.is_tilable();
    });
    ext.gnome_auto_tiling.restore(gnome_forest => gnome_forest.rebuild(trees, window_of));
}
