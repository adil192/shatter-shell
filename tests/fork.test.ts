import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ShatterWindow } from '../src/core/shatter_window.js';
import type { Layout, Node, TabBars } from '../src/core/tree/node.js';

import { monitorID, workspaceID } from '../src/core/ids.js';
import { LayoutSizes } from '../src/core/layout_sizes.js';
import { Fork } from '../src/core/tree/fork.js';
import { NodeLeaf } from '../src/core/tree/node.js';
import { Orientation } from '../src/core/tree/orientation.js';
import { Tree, type WorkspaceList } from '../src/core/tree/tree.js';
import { FakeTabBar } from './fake_tree.js';

class FakeWorkspaces implements WorkspaceList {
    all: Array<object> = [{ name: 'A' }, { name: 'B' }];
    index_of(workspace: object) {
        return this.all.indexOf(workspace);
    }
    at(index: number) {
        return this.all[index] ?? null;
    }
    active() {
        return this.all[0]!;
    }
}

function window(id: number, minimum: [number, number] = [0, 0]): ShatterWindow {
    return { id, leaf: null, minimum_size: () => minimum, frame: () => Mtk.Rectangle.new(0, 0, 0, 0) };
}

class FakeLayout implements Layout {
    readonly gap_inner: number = 8;
    readonly gap_inner_half: number = 4;
    moving = false;
    placed = new Map<number, Mtk.Rectangle>();
    parents = new Map<number, Fork>();
    restacked: Array<NodeLeaf> = [];
    tab_height() {
        return 20;
    }
    manually_moved() {
        return this.moving;
    }
    place(window: number, parent: Fork, rect: Mtk.Rectangle) {
        this.placed.set(window, rect.copy());
        this.parents.set(window, parent);
    }
    restack(leaf: NodeLeaf) {
        this.restacked.push(leaf);
    }
}

const at = (x: number, y: number, width: number, height: number) => Mtk.Rectangle.new(x, y, width, height);

function workspaces_and_tree(make_root: (tree: Tree) => Fork) {
    const workspaces = new FakeWorkspaces();
    return { workspaces, tree: new Tree(monitorID(0), workspaces.all[0]!, true, workspaces, make_root) };
}

function root(left: Node, right: Node | null, orientation = Orientation.HORIZONTAL, area = at(0, 0, 1000, 500)): Fork {
    return workspaces_and_tree(tree => new Fork(left, right, area, tree, orientation)).tree.root;
}

function below(left: Node, right: Node | null, area: Mtk.Rectangle, orientation = Orientation.HORIZONTAL): Fork {
    let fork: Fork | null = null;
    workspaces_and_tree(tree => {
        fork = new Fork(left, right, area, tree, orientation);
        return new Fork(new NodeLeaf(window(100)), null, at(0, 0, 1, 1), tree);
    });
    return fork!;
}

const two_windows = (orientation = Orientation.HORIZONTAL) =>
    root(new NodeLeaf(window(1)), new NodeLeaf(window(2)), orientation);

function stack_of(...windows: Array<ShatterWindow>): NodeLeaf {
    const leaf = new NodeLeaf(windows[0]!);
    leaf.give_tabs(() => new FakeTabBar());
    for (const other of windows.slice(1)) leaf.insert(null, other, true);
    return leaf;
}

const ids = (leaf: NodeLeaf) => leaf.windows.map(window => window.id);

describe('Tree', () => {
    test('finds the index of its workspace, which stays put when others are removed', () => {
        const { workspaces, tree } = workspaces_and_tree(
            tree => new Fork(new NodeLeaf(window(1)), null, at(0, 0, 1, 1), tree),
        );
        assert.equal(tree.index(), 0);
        assert.equal(tree.is_on(workspaceID(0)), true);

        workspaces.all.unshift({ name: 'new' });
        assert.equal(tree.index(), 1);
        assert.equal(tree.is_on(workspaceID(1)), true);
    });

    test('says when its workspace is gone, and moves to another by index', () => {
        const { workspaces, tree } = workspaces_and_tree(
            tree => new Fork(new NodeLeaf(window(1)), null, at(0, 0, 1, 1), tree),
        );
        tree.move_to(workspaceID(1));
        assert.equal(tree.workspace, workspaces.all[1]);

        workspaces.all.splice(1, 1);
        assert.equal(tree.index(), -1);
    });
});

describe('Fork.measure', () => {
    test('a branch keeps room for the minimum size of the other', () => {
        const layout = new FakeLayout();
        const fork = root(new NodeLeaf(window(1)), new NodeLeaf(window(2, [700, 0])));
        fork.measure(layout, fork.area);
        assert.deepEqual(layout.placed.get(1), at(0, 0, 292, 500));
        assert.deepEqual(layout.placed.get(2), at(300, 0, 700, 500));
        assert.equal(fork.length_left, 296);
    });

    test('a fork node whose fork has left the tree places nothing', () => {
        const gone = below(new NodeLeaf(window(2)), null, at(0, 0, 1, 1));
        gone.detached = true;
        const fork = root(new NodeLeaf(window(1)), gone);
        const layout = new FakeLayout();
        fork.measure(layout, fork.area);
        assert.deepEqual([...layout.placed.keys()], [1]);
    });

    test('splits its area in half between its branches, less the gap', () => {
        const layout = new FakeLayout();
        two_windows().measure(layout, at(0, 0, 1000, 500));
        assert.deepEqual(layout.placed.get(1), at(0, 0, 496, 500));
        assert.deepEqual(layout.placed.get(2), at(504, 0, 496, 500));
    });

    test("cuts a half pixel of an odd gap toward zero, as mutter's rectangles do", () => {
        const layout = new FakeLayout();
        Object.assign(layout, { gap_inner: 5, gap_inner_half: 2.5 });
        two_windows().measure(layout, at(0, 0, 1000, 500));
        assert.deepEqual(layout.placed.get(1), at(0, 0, 497, 500));
        assert.deepEqual(layout.placed.get(2), at(502, 0, 497, 500));
    });

    test('splits one above the other when vertical', () => {
        const layout = new FakeLayout();
        two_windows(Orientation.VERTICAL).measure(layout, at(0, 0, 1000, 500));
        assert.deepEqual(layout.placed.get(1), at(0, 0, 1000, 246));
        assert.deepEqual(layout.placed.get(2), at(0, 254, 1000, 246));
    });

    test('a split near the middle stays in the middle, and others snap to 32 pixels', () => {
        const near = two_windows();
        near.length_left = 520;
        const layout = new FakeLayout();
        near.measure(layout, near.area);
        assert.equal(layout.placed.get(1)?.width, 496);

        const down = two_windows();
        down.length_left = 300;
        down.measure(layout, down.area);
        assert.equal(layout.placed.get(1)?.width, 288 - 4);

        const up = two_windows();
        up.length_left = 310;
        up.measure(layout, up.area);
        assert.equal(layout.placed.get(1)?.width, 320 - 4);
    });

    test('a fork with one branch gives it all of its area', () => {
        const fork = root(new NodeLeaf(window(1)), null);
        const layout = new FakeLayout();
        fork.measure(layout, fork.area);
        assert.deepEqual(layout.placed.get(1), at(0, 0, 1000, 500));
    });

    test('a fork below the top keeps its ratio in its new area', () => {
        const fork = below(new NodeLeaf(window(1)), new NodeLeaf(window(2)), at(0, 0, 1000, 500));
        fork.length_left = 250;
        const layout = new FakeLayout();
        fork.measure(layout, at(0, 0, 2000, 500));
        assert.equal(fork.length_left, 500);
        assert.deepEqual(fork.area, at(0, 0, 2000, 500));
    });

    test('a tabbed leaf keeps room for its tab bar, and asks for it to be placed', () => {
        const stacked = stack_of(window(1), window(3));
        const fork = root(stacked, new NodeLeaf(window(2)));
        const layout = new FakeLayout();

        fork.measure(layout, fork.area);

        assert.deepEqual(layout.placed.get(1), at(0, 20, 496, 480));
        assert.deepEqual(layout.placed.get(3), at(0, 20, 496, 480));
        assert.deepEqual(layout.restacked, [stacked]);
    });

    test('a nested fork is measured in its branch', () => {
        const inner = below(new NodeLeaf(window(2)), new NodeLeaf(window(3)), at(0, 0, 1, 1), Orientation.VERTICAL);
        const fork = root(new NodeLeaf(window(1)), inner);
        const layout = new FakeLayout();

        fork.measure(layout, fork.area);

        assert.deepEqual(layout.placed.get(2), at(504, 0, 496, 246));
        assert.deepEqual(layout.placed.get(3), at(504, 254, 496, 246));
        assert.equal(layout.parents.get(2), inner);
    });
});

describe('minimum sizes', () => {
    test("a nested fork needs its sides' minimum sizes, plus the gap between them", () => {
        const inner = below(
            new NodeLeaf(window(2, [300, 0])),
            stack_of(window(3, [200, 100]), window(4, [250, 80])),
            at(0, 0, 1, 1),
            Orientation.VERTICAL,
        );
        const fork = root(new NodeLeaf(window(1, [100, 50])), inner);
        fork.length_left = 900;
        fork.measure(new FakeLayout(), fork.area);
        assert.equal(fork.length_left, 1000 - 300 - 4);
    });

    test('a stack needs the largest minimum size of its windows, plus its tab bar', () => {
        const fork = root(
            new NodeLeaf(window(1)),
            stack_of(window(2, [0, 300]), window(3, [0, 350])),
            Orientation.VERTICAL,
        );
        fork.length_left = 400;
        fork.measure(new FakeLayout(), fork.area);
        assert.equal(fork.length_left, 500 - 370 - 4);
    });

    test('a fork that has left the tree needs no room', () => {
        const gone = below(new NodeLeaf(window(2, [900, 0])), null, at(0, 0, 1, 1));
        gone.detached = true;
        const fork = root(new NodeLeaf(window(1)), gone);
        fork.length_left = 900;
        fork.measure(new FakeLayout(), fork.area);
        assert.equal(fork.length_left, 900);
    });
});

describe('Fork', () => {
    test('finds the branch that holds a window, alone or in a stack', () => {
        const fork = root(new NodeLeaf(window(1)), stack_of(window(2), window(3)));
        assert.equal(fork.find_branch(1), fork.left);
        assert.equal(fork.find_branch(3), fork.right);
        assert.equal(fork.find_branch(9), null);
    });

    test('links the windows of its leaves to them', () => {
        const one = window(1);
        const fork = root(new NodeLeaf(one), new NodeLeaf(window(2)));
        assert.equal(one.leaf, fork.left);
    });

    describe('replace_window', () => {
        class FakeTabBars implements TabBars {
            updated: Array<NodeLeaf> = [];
            update_stack(leaf: NodeLeaf) {
                this.updated.push(leaf);
            }
        }

        test('puts another window in the place of a lone one, once called', () => {
            const fork = two_windows();
            const replace = fork.replace_window(new FakeTabBars(), window(2), window(9));
            assert.ok(replace);
            assert.equal(fork.right?.lone_window()?.id === 2, true);

            replace();
            assert.equal(fork.right?.lone_window()?.id === 9, true);
        });

        test('in a stack, also draws its tab bar again', () => {
            const stacked = stack_of(window(1), window(3));
            const fork = root(stacked, new NodeLeaf(window(2)));
            const tabs = new FakeTabBars();

            fork.replace_window(tabs, window(3), window(9))?.();

            assert.deepEqual(ids(stacked), [1, 9]);
            assert.deepEqual(tabs.updated, [stacked]);
        });

        test('nothing for a window that is in neither branch', () => {
            assert.equal(two_windows().replace_window(new FakeTabBars(), window(9), window(8)), null);
        });
    });

    test('the areas of its branches are split at its left length, less the gap', () => {
        const fork = two_windows();
        fork.length_left = 600;
        const sizes = new LayoutSizes(1);
        sizes.set_gap_inner(2);
        assert.deepEqual(fork.area_of_left(sizes), at(0, 0, 596, 500));
        assert.deepEqual(fork.area_of_right(sizes), at(604, 0, 396, 500));
    });

    test('set_ratio keeps both branches at least 256 pixels', () => {
        const fork = two_windows();
        assert.equal(fork.set_ratio(100).length_left, 256);
        assert.equal(fork.set_ratio(900).length_left, 1000 - 256);
        assert.equal(fork.set_ratio(400.4).length_left, 400);
    });

    test('toggling the orientation swaps the branches every second time', () => {
        const fork = two_windows();
        const [left, right] = [fork.left, fork.right];

        fork.toggle_orientation();
        assert.equal(fork.orientation, Orientation.VERTICAL);
        assert.equal(fork.left, left);

        fork.toggle_orientation();
        assert.equal(fork.orientation, Orientation.HORIZONTAL);
        assert.equal(fork.left, right);
        assert.equal(fork.right, left);
    });

    test('rebalancing splits along the longer side', () => {
        const fork = root(
            new NodeLeaf(window(1)),
            new NodeLeaf(window(2)),
            Orientation.HORIZONTAL,
            at(0, 0, 500, 1000),
        );
        fork.rebalance_orientation();
        assert.equal(fork.orientation, Orientation.VERTICAL);
        assert.equal(fork.orientation_changed, true);
    });
});

describe('Fork tabs', () => {
    const ids = (leaf: NodeLeaf) => leaf.windows.map(each => each.id);

    test('toggling a lone window gives its leaf tabs and a tab bar', () => {
        const fork = two_windows();
        const bar = new FakeTabBar();
        assert.equal(
            fork.unstack(1, true, () => bar),
            true,
        );
        const leaf = fork.left;
        assert.ok(leaf instanceof NodeLeaf);
        assert.equal(leaf.bar, bar);
    });

    test('a lone window only gets tabs when toggled', () => {
        const fork = two_windows();
        assert.equal(
            fork.unstack(2, false, () => new FakeTabBar()),
            false,
        );
        assert.equal(fork.right instanceof NodeLeaf && fork.right.tabbed, false);
    });

    test('a stack of only that window loses its tabs and tab bar', () => {
        const fork = two_windows();
        const bar = new FakeTabBar();
        fork.unstack(2, true, () => bar);

        assert.equal(
            fork.unstack(2, false, () => new FakeTabBar()),
            true,
        );
        assert.equal(fork.right instanceof NodeLeaf && fork.right.tabbed, false);
        assert.equal(bar.destroyed, true);
    });

    test('a stack of several windows keeps its tabs', () => {
        const stacked = stack_of(window(1), window(3));
        const fork = root(stacked, new NodeLeaf(window(2)));
        assert.equal(
            fork.unstack(1, true, () => new FakeTabBar()),
            false,
        );
        assert.equal(stacked.tabbed, true);
        assert.deepEqual(ids(stacked), [1, 3]);
    });

    test('a root fork keeps its only leaf when the leaf loses its tabs', () => {
        const leaf = new NodeLeaf(window(1));
        const fork = root(leaf, null);
        fork.unstack(1, true, () => new FakeTabBar());

        fork.unstack(1, true, () => new FakeTabBar());

        assert.equal(fork.left, leaf);
        assert.equal(fork.right, null);
        assert.equal(fork.detached, false);
    });

    test('making a stack gives a window that is not stacked tabs, and leaves others alone', () => {
        const fork = two_windows();
        assert.equal(
            fork.create_stack(1, () => new FakeTabBar()),
            true,
        );
        assert.equal(
            fork.create_stack(1, () => new FakeTabBar()),
            false,
        );
        assert.equal(
            fork.create_stack(9, () => new FakeTabBar()),
            false,
        );
        assert.equal(fork.right instanceof NodeLeaf && fork.right.tabbed, false);
    });
});
