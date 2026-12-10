import Mtk from 'gi://Mtk';

import type { Fork } from '../src/core/tree/fork.js';
import type { TabBar } from '../src/core/tree/leaf.js';
import type { LayoutSource } from '../src/core/tree/placements.js';

import { monitorID, workspaceID } from '../src/core/ids.js';
import { LayoutSizes } from '../src/core/layout_sizes.js';
import { Forest } from '../src/core/tree/forest.js';
import { ShatterWindow, type WindowKind } from '../src/core/windows/shatter_window.js';

/** A window that tiles by default, with a frame and a minimum size */
export class FakeWindow extends ShatterWindow {
    constructor(
        id: number,
        public rect: Mtk.Rectangle = Mtk.Rectangle.new(0, 0, 0, 0),
        public minimum: [number, number] = [0, 0],
        public facts: Partial<WindowKind> = {},
    ) {
        super(id);
    }
    minimum_size(): [number, number] {
        return this.minimum;
    }
    frame(): Mtk.Rectangle {
        return this.rect.copy();
    }
    kind(): WindowKind {
        return {
            role: null,
            min: null,
            max: null,
            normal: true,
            skips_taskbar: false,
            transient: false,
            wm_class: 'app',
            name: 'App',
            title: 'Title',
            ...this.facts,
        };
    }
}

export class FakeTabBar implements TabBar {
    updates = 0;
    destroyed = false;
    update() {
        this.updates++;
    }
    destroy() {
        this.destroyed = true;
    }
}

export function windows(): Map<number, ShatterWindow> {
    const all = new Map<number, ShatterWindow>();
    for (let id = 1; id <= 24; id++) all.set(id, new FakeWindow(id));
    return all;
}

export function forest_of(focused: number | null = null) {
    const workspaces: Array<object> = [{ name: 'A' }, { name: 'B' }];
    const warnings: Array<string> = [];
    const forest = new Forest(
        { index_of: w => workspaces.indexOf(w), at: i => workspaces[i] ?? null, active: () => workspaces[0]! },
        new LayoutSizes(1),
        { has_focus: window => window === focused },
        message => warnings.push(message),
    );
    return { forest, warnings, w: windows() };
}

export const source = (tab_height = 0): LayoutSource => ({
    gap_inner: 0,
    gap_inner_half: 0,
    tab_height: () => tab_height,
    manually_moved: () => false,
});

export const at = (x: number, y: number, width: number, height: number) => Mtk.Rectangle.new(x, y, width, height);
export const AUTO = { auto: 0 } as const;

export function forest_with_one(focused: number | null = null) {
    const made = forest_of(focused);
    const top = made.forest.add_tree(made.w.get(1)!, at(0, 0, 1000, 500), [monitorID(0), workspaceID(0)], true).root;
    return { ...made, top, win: (id: number) => made.w.get(id)! };
}

export const fork_of = (window: ShatterWindow) => window.leaf?.parent ?? null;
export const lone = (fork: Fork, side: 'left' | 'right') => fork[side]?.lone_window()?.id ?? null;
