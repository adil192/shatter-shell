import Mtk from 'gi://Mtk';

import type { ShatterWindow } from '../src/core/shatter_window.js';
import type { Fork } from '../src/core/tree/fork.js';
import type { NodeLeaf, TabBars } from '../src/core/tree/node.js';
import type { LayoutSource } from '../src/core/tree/placements.js';

import { monitorID, workspaceID } from '../src/core/ids.js';
import { LayoutSizes } from '../src/core/layout_sizes.js';
import { Forest, type TabBar } from '../src/core/tree/forest.js';

export class FakeTabBar implements TabBar {
    activated: Array<number> = [];
    destroyed = false;
    activate(window: number) {
        this.activated.push(window);
    }
    destroy() {
        this.destroyed = true;
    }
}

export function windows(): Map<number, ShatterWindow> {
    const all = new Map<number, ShatterWindow>();
    for (let id = 1; id <= 24; id++)
        all.set(id, { id, leaf: null, minimum_size: () => [0, 0], frame: () => Mtk.Rectangle.new(0, 0, 0, 0) });
    return all;
}

export function forest_of(focused: number | null = null) {
    const workspaces: Array<object> = [{ name: 'A' }, { name: 'B' }];
    const updated: Array<NodeLeaf> = [];
    const warnings: Array<string> = [];
    const tabs: TabBars = { update_stack: leaf => updated.push(leaf) };
    const forest = new Forest<FakeTabBar>(
        { index_of: w => workspaces.indexOf(w), at: i => workspaces[i] ?? null, active: () => workspaces[0]! },
        new LayoutSizes(1),
        { has_focus: window => window === focused },
        message => warnings.push(message),
    );
    return { forest, tabs, updated, warnings, w: windows() };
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
