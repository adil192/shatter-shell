import Mtk from 'gi://Mtk';

import type { Fork } from '../src/core/tree/fork.js';
import type { Layout } from '../src/core/tree/layout.js';
import type { TabBar } from '../src/core/tree/tab_bar.js';
import type { Workspace } from '../src/core/tree/workspace_list.js';

import { monitorID, workspaceID, type WorkspaceID } from '../src/core/common/ids.js';
import { LayoutSizes } from '../src/core/layout_sizes.js';
import { Forest } from '../src/core/tree/forest.js';
import { ShatterWindow, type WindowKind } from '../src/core/windows/shatter_window.js';

/** A window that tiles by default, with a frame and a minimum size */
export class FakeWindow extends ShatterWindow {
    on_move: (rect: Mtk.Rectangle) => void = () => {};
    on_change_workspace: (workspace: WorkspaceID) => void = () => {};
    focused = false;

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
    move(rect: Mtk.Rectangle) {
        this.on_move(rect);
    }
    change_workspace(workspace: WorkspaceID) {
        this.on_change_workspace(workspace);
    }
    has_focus(): boolean {
        return this.focused;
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

/** A workspace whose index only the WorkspaceList may know */
export const workspace = (): Workspace => ({
    index: () => {
        throw new Error('core asked a workspace for its index');
    },
});

export class FakeTabBar implements TabBar {
    redraws = 0;
    destroyed = false;
    redraw() {
        this.redraws += 1;
    }
    destroy() {
        this.destroyed = true;
    }
}

export function windows(moved: Map<number, Mtk.Rectangle>, focused: number | null): Map<number, ShatterWindow> {
    const all = new Map<number, ShatterWindow>();
    for (let id = 1; id <= 24; id++) {
        const window = new FakeWindow(id);
        window.on_move = rect => moved.set(id, rect.copy());
        window.focused = id === focused;
        all.set(id, window);
    }
    return all;
}

export function forest_of(focused: number | null = null) {
    const workspaces: Array<Workspace> = [workspace(), workspace()];
    const forest = new Forest(
        {
            index_of: w => workspaceID(workspaces.indexOf(w)),
            at: i => workspaces[i] ?? null,
            active: () => workspaces[0]!,
        },
        new LayoutSizes(1),
    );
    const moved = new Map<number, Mtk.Rectangle>();
    return { forest, moved, w: windows(moved, focused) };
}

export const layout_of = (tab_height = 0): Layout => ({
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
export const lone = (fork: Fork, side: 'left' | 'right') => {
    const branch = fork[side];
    return branch?.is_leaf() && !branch.tabbed ? branch.active.id : null;
};
