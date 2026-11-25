import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import type { Layout } from '../src/core/layout.js';
import type { Leaf } from '../src/core/leaf.js';
import type { ShatterWindow } from '../src/core/shatter_window.js';
import type { TabBar } from '../src/core/tab_bar.js';
import type { Workspace, WorkspaceList } from '../src/core/workspace_list.js';

import { Fork } from '../src/core/fork.js';
import { monitorID, windowID, workspaceID } from '../src/core/ids.js';
import { LayoutSizes } from '../src/core/layout_sizes.js';
import { Node, NodeKind } from '../src/core/node.js';
import { Orientation } from '../src/core/orientation.js';
import { Tree, type TreeJson } from '../src/core/tree.js';

/** A workspace whose index only the WorkspaceList may know */
const workspace = (): Workspace => ({
    index: () => {
        throw new Error('core asked a workspace for its index');
    },
});

class FakeWorkspaces implements WorkspaceList {
    all: Array<Workspace> = [workspace(), workspace()];
    index_of(workspace: Workspace) {
        return workspaceID(this.all.indexOf(workspace));
    }
    at(index: number) {
        return this.all[index] ?? null;
    }
    active() {
        return this.all[0]!;
    }
}

const holds = (branch: Node | null, id: number) =>
    branch?.is_leaf() === true && branch.inner.windows.some(window => window.id === id);

const moved = new Map<number, Mtk.Rectangle>();
const moved_to = new Map<number, WorkspaceID>();

function window(id: number, minimum: [number, number] = [0, 0]): ShatterWindow {
    return {
        id: windowID(id),
        leaf: null,
        minimum_size: () => minimum,
        frame: () => Mtk.Rectangle.new(0, 0, 0, 0),
        move: rect => moved.set(id, rect.copy()),
        change_workspace: workspace => moved_to.set(id, workspace),
        has_focus: () => false,
    };
}

class FakeLayout implements Layout {
    readonly gap_inner: number = 8;
    readonly gap_inner_half: number = 4;
    moving = false;
    tab_height() {
        return 20;
    }
    manually_moved() {
        return this.moving;
    }
}

const at = (x: number, y: number, width: number, height: number) => Mtk.Rectangle.new(x, y, width, height);

function workspaces_and_tree(make_root: (tree: Tree) => Fork) {
    const workspaces = new FakeWorkspaces();
    const tree = new Tree(monitorID(0), workspaces.all[0]!, true, workspaces);
    tree.root = make_root(tree);
    return { workspaces, tree };
}

function root(left: Node, right: Node | null, orientation = Orientation.HORIZONTAL, area = at(0, 0, 1000, 500)): Fork {
    return workspaces_and_tree(tree => new Fork(left, right, area, tree, orientation)).tree.root;
}

function below(left: Node, right: Node | null, area: Mtk.Rectangle, orientation = Orientation.HORIZONTAL): Fork {
    let fork: Fork | null = null;
    workspaces_and_tree(tree => {
        fork = new Fork(left, right, area, tree, orientation);
        return new Fork(Node.window(window(100)), null, at(0, 0, 1, 1), tree);
    });
    return fork!;
}

const two_windows = (orientation = Orientation.HORIZONTAL) =>
    root(Node.window(window(1)), Node.window(window(2)), orientation);

class FakeTabBar implements TabBar {
    redraws = 0;
    redraw() {
        this.redraws += 1;
    }
    destroy() {}
}

function stack_of(...windows: Array<ShatterWindow>): Node<Leaf> {
    const leaf = Node.window(windows[0]!);
    leaf.inner.create_tab_bar(() => new FakeTabBar());
    for (const other of windows.slice(1)) leaf.inner.insert(other, true);
    return leaf;
}

const ids = (leaf: Leaf) => leaf.windows.map(window => window.id);

describe('Tree', () => {
    describe('fromJson', () => {
        const revived = new Map<number, Fork>();
        let saved: TreeJson;

        beforeEach(() => {
            revived.clear();
            const { tree } = workspaces_and_tree(tree => {
                const child = new Fork(Node.window(window(2)), Node.window(window(3)), at(500, 0, 500, 500), tree);
                return new Fork(Node.window(window(1)), Node.fork(child), at(0, 0, 1000, 500), tree);
            });
            tree.move_to(workspaceID(1));
            saved = tree.toJson();
        });

        const revive = (...open: Array<number>) => {
            const windows = new Map(open.map(id => [id, window(id)]));
            return Tree.fromJson(saved, new FakeWorkspaces(), true, id => windows.get(id) ?? null, revived);
        };

        test('brings back the same forks, which all share the tree', () => {
            const tree = revive(1, 2, 3)!;

            assert.equal(tree.index(), 1);
            assert.equal(tree.root.is_root, true);
            assert.ok(holds(tree.root.left, 1));
            assert.ok(tree.root.right?.inner.kind === NodeKind.FORK);
            const child = tree.root.right.inner.fork;
            assert.ok(holds(child.left, 2) && holds(child.right, 3));
            assert.equal(child.tree, tree);
            assert.deepEqual([...revived.values()], [child, tree.root]);
        });

        test('a fork left with one branch gives way to it', () => {
            const tree = revive(1, 3)!;

            assert.ok(holds(tree.root.left, 1) && holds(tree.root.right, 3));
            assert.deepEqual([...revived], [[saved.root.id, tree.root]]);
        });

        test('a root left with one window keeps it, and its area', () => {
            const tree = revive(3)!;

            assert.ok(holds(tree.root.left, 3));
            assert.equal(tree.root.right, null);
            assert.equal(tree.root.area.width, 1000);
        });

        test('a root left with only a fork takes its branches', () => {
            const tree = revive(2, 3)!;

            assert.ok(holds(tree.root.left, 2) && holds(tree.root.right, 3));
            assert.deepEqual([...revived], [[saved.root.id, tree.root]]);
        });

        test('is null when all of its windows are closed', () => {
            assert.equal(revive(), null);
            assert.equal(revived.size, 0);
        });
    });

    test('finds the index of its workspace, which stays put when others are removed', () => {
        const { workspaces, tree } = workspaces_and_tree(
            tree => new Fork(Node.window(window(1)), null, at(0, 0, 1, 1), tree),
        );
        assert.equal(tree.index(), 0);
        assert.equal(tree.is_on(workspaceID(0)), true);

        workspaces.all.unshift(workspace());
        assert.equal(tree.index(), 1);
        assert.equal(tree.is_on(workspaceID(1)), true);
    });

    test('says when its workspace is gone, and moves to another by index', () => {
        const { workspaces, tree } = workspaces_and_tree(
            tree => new Fork(Node.window(window(1)), null, at(0, 0, 1, 1), tree),
        );
        tree.move_to(workspaceID(1));
        assert.equal(tree.workspace, workspaces.all[1]);

        workspaces.all.splice(1, 1);
        assert.equal(tree.index(), -1);
    });

    test('migrates with its windows to another monitor and workspace, and lays them out there', () => {
        moved.clear();
        const { workspaces, tree } = workspaces_and_tree(
            tree => new Fork(Node.window(window(1)), Node.window(window(2)), at(0, 0, 1000, 500), tree),
        );

        tree.migrate(new FakeLayout(), monitorID(1), workspaceID(1), false, at(2000, 0, 1000, 500));

        assert.equal(tree.monitor, monitorID(1));
        assert.equal(tree.workspace, workspaces.all[1]);
        assert.equal(tree.on_primary_display, false);
        assert.deepEqual(
            [...moved_to],
            [
                [1, 1],
                [2, 1],
            ],
        );
        assert.deepEqual(tree.root.area, at(2000, 0, 1000, 500));
        assert.deepEqual(moved.get(2), at(2504, 0, 496, 500));
    });
});

describe('Fork.lay_out', () => {
    beforeEach(() => moved.clear());

    test('a branch keeps room for the minimum size of the other', () => {
        const layout = new FakeLayout();
        const fork = root(Node.window(window(1)), Node.window(window(2, [700, 0])));
        fork.lay_out(layout, fork.area);
        assert.deepEqual(moved.get(1), at(0, 0, 292, 500));
        assert.deepEqual(moved.get(2), at(300, 0, 700, 500));
        assert.equal(fork.length_left, 296);
    });

    test('splits its area in half between its branches, less the gap', () => {
        const layout = new FakeLayout();
        two_windows().lay_out(layout, at(0, 0, 1000, 500));
        assert.deepEqual(moved.get(1), at(0, 0, 496, 500));
        assert.deepEqual(moved.get(2), at(504, 0, 496, 500));
    });

    test("cuts a half pixel of an odd gap toward zero, as mutter's rectangles do", () => {
        const layout = new FakeLayout();
        Object.assign(layout, { gap_inner: 5, gap_inner_half: 2.5 });
        two_windows().lay_out(layout, at(0, 0, 1000, 500));
        assert.deepEqual(moved.get(1), at(0, 0, 497, 500));
        assert.deepEqual(moved.get(2), at(502, 0, 497, 500));
    });

    test('splits one above the other when vertical', () => {
        const layout = new FakeLayout();
        two_windows(Orientation.VERTICAL).lay_out(layout, at(0, 0, 1000, 500));
        assert.deepEqual(moved.get(1), at(0, 0, 1000, 246));
        assert.deepEqual(moved.get(2), at(0, 254, 1000, 246));
    });

    test('a split near the middle stays in the middle, and others snap to 32 pixels', () => {
        const near = two_windows();
        near.length_left = 520;
        const layout = new FakeLayout();
        near.lay_out(layout, near.area);
        assert.equal(moved.get(1)?.width, 496);

        const down = two_windows();
        down.length_left = 300;
        down.lay_out(layout, down.area);
        assert.equal(moved.get(1)?.width, 288 - 4);

        const up = two_windows();
        up.length_left = 310;
        up.lay_out(layout, up.area);
        assert.equal(moved.get(1)?.width, 320 - 4);
    });

    test('a fork with one branch gives it all of its area', () => {
        const fork = root(Node.window(window(1)), null);
        const layout = new FakeLayout();
        fork.lay_out(layout, fork.area);
        assert.deepEqual(moved.get(1), at(0, 0, 1000, 500));
    });

    test('a fork below the top keeps its ratio in its new area', () => {
        const fork = below(Node.window(window(1)), Node.window(window(2)), at(0, 0, 1000, 500));
        fork.length_left = 250;
        const layout = new FakeLayout();
        fork.lay_out(layout, at(0, 0, 2000, 500));
        assert.equal(fork.length_left, 500);
        assert.deepEqual(fork.area, at(0, 0, 2000, 500));
    });

    test('a tabbed leaf keeps room for its tab bar, and draws it again', () => {
        const tab_bar = new FakeTabBar();
        const stacked = Node.window(window(1));
        stacked.inner.insert(window(3), true);
        stacked.inner.create_tab_bar(() => tab_bar);
        const fork = root(stacked, Node.window(window(2)));
        const layout = new FakeLayout();

        fork.lay_out(layout, fork.area);

        assert.deepEqual(moved.get(1), at(0, 20, 496, 480));
        assert.deepEqual(moved.get(3), at(0, 20, 496, 480));
        assert.equal(tab_bar.redraws, 1);
    });

    test('a nested fork is laid out in its branch', () => {
        const inner = below(Node.window(window(2)), Node.window(window(3)), at(0, 0, 1, 1), Orientation.VERTICAL);
        const fork = root(Node.window(window(1)), Node.fork(inner));
        const layout = new FakeLayout();

        fork.lay_out(layout, fork.area);

        assert.deepEqual(moved.get(2), at(504, 0, 496, 246));
        assert.deepEqual(moved.get(3), at(504, 254, 496, 246));
    });
});

describe('Fork', () => {
    test('finds the branch that holds a window, alone or in a stack', () => {
        const [one, two, three] = [window(1), window(2), window(3)];
        const fork = root(Node.window(one), stack_of(two, three));
        assert.equal(fork.find_branch(one), fork.left);
        assert.equal(fork.find_branch(three), fork.right);
        assert.equal(fork.find_branch(window(9)), null);
    });

    test('links the windows of its leaves to them', () => {
        const one = window(1);
        const fork = root(Node.window(one), Node.window(window(2)));
        assert.equal(one.leaf, fork.left.inner);
    });

    describe('replace_window', () => {
        test('puts another window in the place of a lone one, once called', () => {
            const [two, nine] = [window(2), window(9)];
            const fork = root(Node.window(window(1)), Node.window(two));
            const replace = fork.replace_window(two, nine);
            assert.ok(replace);
            assert.equal(fork.right?.has(two), true);

            replace();
            assert.equal(fork.right?.has(nine), true);
        });

        test('in a stack, also draws its tab bar again', () => {
            const tab_bar = new FakeTabBar();
            const stacked = Node.window(window(1));
            const three = window(3);
            stacked.inner.insert(three, true);
            stacked.inner.create_tab_bar(() => tab_bar);
            const fork = root(stacked, Node.window(window(2)));

            fork.replace_window(three, window(9))?.();

            assert.deepEqual(ids(stacked.inner), [1, 9]);
            assert.equal(tab_bar.redraws, 1);
        });

        test('nothing for a window that is in neither branch', () => {
            assert.equal(two_windows().replace_window(window(9), window(8)), null);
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
        const fork = root(Node.window(window(1)), Node.window(window(2)), Orientation.HORIZONTAL, at(0, 0, 500, 1000));
        fork.rebalance_orientation();
        assert.equal(fork.orientation, Orientation.VERTICAL);
        assert.equal(fork.orientation_changed, true);
    });
});
