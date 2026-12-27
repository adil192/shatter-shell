import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { MoveBy } from '../src/core/forest.js';
import type { Fork } from '../src/core/fork.js';
import type { Layout } from '../src/core/layout.js';
import type { Leaf } from '../src/core/leaf.js';
import type { ShatterWindow } from '../src/core/shatter_window.js';
import type { TabBar } from '../src/core/tab_bar.js';
import type { Workspace } from '../src/core/workspace_list.js';

import { Forest } from '../src/core/forest.js';
import { Side } from '../src/core/geom.js';
import { monitorID, windowID, workspaceID } from '../src/core/ids.js';
import { LayoutSizes } from '../src/core/layout_sizes.js';
import { Movement } from '../src/core/movement.js';
import { NodeKind } from '../src/core/node.js';
import { Orientation } from '../src/core/orientation.js';

/** A workspace whose index only the WorkspaceList may know */
const workspace = (): Workspace => ({
    index: () => {
        throw new Error('core asked a workspace for its index');
    },
});

class FakeTabBar implements TabBar {
    redraws = 0;
    destroyed = false;
    redraw() {
        this.redraws += 1;
    }
    destroy() {
        this.destroyed = true;
    }
}

function windows(moved: Map<number, Mtk.Rectangle>, focused: number | null): Map<number, ShatterWindow> {
    const all = new Map<number, ShatterWindow>();
    for (let id = 1; id <= 24; id++)
        all.set(id, {
            id: windowID(id),
            leaf: null,
            minimum_size: () => [0, 0],
            frame: () => Mtk.Rectangle.new(0, 0, 0, 0),
            move: rect => moved.set(id, rect.copy()),
            change_workspace: () => {},
            has_focus: () => id === focused,
        });
    return all;
}

function forest_of(focused: number | null = null) {
    const workspaces: Array<Workspace> = [workspace(), workspace()];
    const warnings: Array<string> = [];
    const forest = new Forest<FakeTabBar>(
        {
            index_of: w => workspaceID(workspaces.indexOf(w)),
            at: i => workspaces[i] ?? null,
            active: () => workspaces[0]!,
        },
        new LayoutSizes(1),
        { warn: message => warnings.push(message), error: message => warnings.push(message) },
    );
    const moved = new Map<number, Mtk.Rectangle>();
    return { forest, warnings, moved, w: windows(moved, focused) };
}

const layout_of = (tab_height = 0): Layout => ({
    gap_inner: 0,
    gap_inner_half: 0,
    tab_height: () => tab_height,
    manually_moved: () => false,
});

const at = (x: number, y: number, width: number, height: number) => Mtk.Rectangle.new(x, y, width, height);
const AUTO = { auto: 0 } as const;

function forest_with_one(focused: number | null = null) {
    const made = forest_of(focused);
    const top = made.forest.add_tree(made.w.get(1)!, at(0, 0, 1000, 500), [monitorID(0), workspaceID(0)], true).root;
    return { ...made, top, win: (id: number) => made.w.get(id)! };
}

const fork_of = (window: ShatterWindow) => window.leaf?.parent ?? null;
const lone = (fork: Fork, side: 'left' | 'right') => {
    const branch = fork[side];
    return branch?.is_leaf() && !branch.inner.tabbed ? branch.inner.active.id : null;
};

describe('Forest', () => {
    test('a new tree has one window, on its monitor and workspace', () => {
        const { forest, top } = forest_with_one();
        assert.equal(top.is_root, true);
        assert.equal(lone(top, 'left'), 1);
        assert.equal(top.right, null);
        assert.equal(top.workspace, 0);
        assert.equal(top.on_primary_display, true);
        assert.equal(forest.find_tree([monitorID(0), workspaceID(0)])?.root, top);
        assert.equal(forest.find_tree([monitorID(0), workspaceID(1)]), null);
        assert.deepEqual(
            [...forest.trees].map(tree => tree.root),
            [top],
        );
    });

    test('a window attached to a lone window takes the other branch of its fork', () => {
        const { forest, top, win } = forest_with_one();
        assert.equal(forest.attach_window(win(1), win(2), AUTO, false), top);
        assert.equal(lone(top, 'right'), 2);
        assert.equal(fork_of(win(2)), top);
    });

    test('a window attached to one of two windows gets a new fork with it', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        const fork = forest.attach_window(win(1), win(3), AUTO, false);

        assert.equal(fork, top);
        assert.equal(top.left.inner.kind, NodeKind.FORK);
        const inner = top.left.inner.kind === NodeKind.FORK ? top.left.inner.fork : null;
        assert.ok(inner);
        assert.equal(lone(inner, 'left'), 1);
        assert.equal(lone(inner, 'right'), 3);
        assert.equal(inner.parent, top);
        assert.equal(fork_of(win(3)), inner);
    });

    test('a window dropped at the left side of another goes left of it, side by side', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        forest.attach_window(win(2), win(3), { side: Side.TOP }, false);

        const inner = top.right?.inner.kind === NodeKind.FORK ? top.right.inner.fork : null;
        assert.ok(inner);
        assert.equal(inner.orientation, Orientation.VERTICAL);
        assert.equal(lone(inner, 'left'), 3);
        assert.equal(lone(inner, 'right'), 2);
    });

    test('nothing is attached to a window that is not in a tree', () => {
        const { forest, win } = forest_with_one();
        assert.equal(forest.attach_window(win(9), win(2), AUTO, false), null);
    });

    test('detaching a window of two leaves the other', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);

        assert.equal(forest.detach(win(2)), top);
        assert.equal(top.right, null);
        assert.equal(fork_of(win(2)), null);
    });

    test('detaching from a nested fork puts the other window in its place, and removes the fork', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        forest.attach_window(win(1), win(3), AUTO, false);
        const inner = fork_of(win(3))!;

        assert.equal(forest.detach(win(3)), top);
        assert.equal(lone(top, 'left'), 1);
        assert.equal(inner.detached, true);
        assert.equal(forest.forks().includes(inner), false);
    });

    test('the last window leaving a tree removes it', () => {
        const { forest, top, win } = forest_with_one();
        assert.equal(forest.detach(win(1)), null);
        assert.equal(top.detached, true);
        assert.equal(top.is_root, false);
        assert.deepEqual([...forest.trees], []);
    });

    describe('stacks', () => {
        function stacked(focused: number | null = null) {
            const made = forest_with_one(focused);
            const leaf = made.top.left.inner;
            assert.ok(leaf.kind === NodeKind.LEAF);
            const tab_bar = new FakeTabBar();
            leaf.create_tab_bar(() => tab_bar);
            leaf.tab_bar_idx = made.forest.stacks.insert(tab_bar);
            return { ...made, leaf, tab_bar };
        }

        const ids = (leaf: Leaf) => leaf.windows.map(window => window.id);

        test('a window attached to a window in a stack joins the stack', () => {
            const { forest, top, leaf, tab_bar, win } = stacked();
            assert.equal(forest.attach_window(win(1), win(2), AUTO, true), top);
            assert.deepEqual(ids(leaf), [1, 2]);
            assert.equal(fork_of(win(2)), top);
            assert.equal(tab_bar.redraws, 1);
        });

        test('its tab is shown if it has the focus', () => {
            const { forest, leaf, win } = stacked(2);
            forest.attach_window(win(1), win(2), AUTO, true);
            assert.equal(leaf.active.id, 2);
        });

        test('a window leaves a stack of several, which keeps its place', () => {
            const { forest, top, leaf, win } = stacked();
            forest.attach_window(win(1), win(2), AUTO, true);
            assert.equal(forest.detach(win(2)), top);
            assert.deepEqual(ids(leaf), [1]);
            assert.equal(top.left.inner, leaf);
        });

        test('the last window leaving a stack takes its tab bar with it', () => {
            const { forest, top, tab_bar, win } = stacked();
            forest.attach_fork(top, win(2), false);
            forest.detach(win(1));
            assert.equal(lone(top, 'left'), 2);
            assert.equal(tab_bar.destroyed, true);
        });
    });

    test('iter walks every branch of the tree below a fork', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        forest.attach_window(win(1), win(3), AUTO, false);
        const found = [...forest.iter(top)].filter(n => n.is_leaf()).map(n => n.inner.windows[0]?.id ?? 0);
        assert.deepEqual(
            found.sort((a, b) => a - b),
            [1, 2, 3],
        );
    });

    test('laying a tree out moves its windows', () => {
        const { forest, top, win, moved } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);

        top.lay_out(layout_of(), top.area);

        assert.deepEqual(moved.get(1), at(0, 0, 500, 500));
    });

    test('resizing a window grows its side of the fork', () => {
        const { forest, top, win, moved } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);

        forest.resize(layout_of(), win(1), Movement.GROW | Movement.RIGHT, at(0, 0, 600, 500));

        assert.equal(top.length_left, 600);
        assert.equal(moved.get(1)?.width, 608);
    });

    describe('the links back up the trees', () => {
        const scan_fork_of = (forest: Forest, window: ShatterWindow) =>
            forest.forks().find(f => f.left.has(window) || f.right?.has(window)) ?? null;

        const scan_parent_of = (forest: Forest, child: Fork) =>
            forest.forks().find(f => f.left.is_fork(child) || f.right?.is_fork(child)) ?? null;

        function random(seed: number) {
            return () => {
                seed = (seed + 0x6d2b79f5) | 0;
                let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        }

        test('agree with walking the trees, through random attaches, detaches, tabs and swaps', () => {
            for (let seed = 1; seed <= 40; seed++) {
                const next = random(seed);
                const pick = <T>(items: Array<T>): T | undefined => items[Math.floor(next() * items.length)];
                const { forest, w } = forest_of();
                const all = [...w.values()];
                const layout = layout_of(20);

                for (let step = 0; step < 300; step++) {
                    const tiled = all.filter(each => scan_fork_of(forest, each) !== null);
                    const untiled = all.filter(each => !tiled.includes(each));
                    const win = pick(tiled);
                    const fork = win === undefined ? null : scan_fork_of(forest, win);

                    switch (Math.floor(next() * 9)) {
                        case 0:
                        case 1: {
                            const add = pick(untiled);
                            if (add === undefined) break;
                            if (win === undefined || next() < 0.1) {
                                const id: MonitorWorkspaceID = [monitorID(0), workspaceID(Math.floor(next() * 2))];
                                if (!forest.find_tree(id)) forest.add_tree(add, at(0, 0, 1000, 500), id, true);
                            } else {
                                const move_by = pick<MoveBy>([AUTO, { side: next() < 0.5 ? Side.TOP : Side.BOTTOM }])!;
                                forest.attach_window(win, add, move_by, next() < 0.5);
                            }
                            break;
                        }
                        case 2:
                            if (win !== undefined) forest.detach(win);
                            break;
                        case 3: {
                            const side = fork && win !== undefined ? fork.find_branch(win) : null;
                            if (!side?.is_leaf() || side.inner.tabbed) break;
                            const tab_bar = new FakeTabBar();
                            side.inner.create_tab_bar(() => tab_bar);
                            side.inner.tab_bar_idx = forest.stacks.insert(tab_bar);
                            fork!.lay_out(layout, fork!.area);
                            break;
                        }
                        case 4: {
                            const side = fork && win !== undefined ? fork.find_branch(win) : null;
                            if (!side?.is_leaf() || !side.inner.tabbed || side.inner.windows.length < 2) break;
                            side.inner.remove(win!);
                            break;
                        }
                        case 5:
                            if (fork && next() < 0.5) {
                                fork.swap_branches();
                            } else if (fork) {
                                fork.toggle_orientation();
                            }
                            break;
                        case 6: {
                            const other = pick(tiled);
                            const other_fork = other === undefined ? null : scan_fork_of(forest, other);
                            if (!fork || !other_fork || win === undefined || other === undefined || win === other)
                                break;
                            const a = fork.replace_window(win, other);
                            const b = other_fork.replace_window(other, win);
                            if (a && b) {
                                a();
                                b();
                            }
                            break;
                        }
                        case 7: {
                            const add = pick(untiled);
                            if (fork && add !== undefined) forest.attach_fork(fork, add, next() < 0.5);
                            break;
                        }
                        case 8:
                            if (fork) fork.lay_out(layout, fork.area);
                            break;
                    }

                    for (const window of all) {
                        assert.equal(fork_of(window), scan_fork_of(forest, window), `seed ${seed}, step ${step}`);
                    }
                    for (const each of forest.forks()) {
                        assert.equal(each.parent, scan_parent_of(forest, each), `seed ${seed}, step ${step}`);
                        assert.equal(
                            each.is_root,
                            [...forest.trees].some(tree => tree.root === each),
                        );
                    }
                }
            }
        });
    });
});
