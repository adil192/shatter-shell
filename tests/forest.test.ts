import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Fork } from '../src/core/tree/fork.js';
import type { NodeLeaf } from '../src/core/tree/node.js';

import { monitorID, workspaceID } from '../src/core/ids.js';
import { Forest } from '../src/core/tree/forest.js';
import { NodeKind } from '../src/core/tree/node.js';
import { Orientation } from '../src/core/tree/orientation.js';
import { AUTO, FakeTabBar, at, fork_of, forest_of, forest_with_one, lone, source } from './fake_tree.js';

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
        const { forest, tabs, top, win } = forest_with_one();
        assert.equal(forest.attach_window(tabs, win(1), win(2), AUTO, false), top);
        assert.equal(lone(top, 'right'), 2);
        assert.equal(fork_of(win(2)), top);
    });

    test('a window attached to one of two windows gets a new fork with it', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        const fork = forest.attach_window(tabs, win(1), win(3), AUTO, false);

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
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        forest.attach_window(tabs, win(2), win(3), { orientation: Orientation.VERTICAL, swap: true }, false);

        const inner = top.right?.inner.kind === NodeKind.FORK ? top.right.inner.fork : null;
        assert.ok(inner);
        assert.equal(inner.orientation, Orientation.VERTICAL);
        assert.equal(lone(inner, 'left'), 3);
        assert.equal(lone(inner, 'right'), 2);
    });

    test('a window moved in by keyboard goes on the side of a lone window it came from', () => {
        const from_left = forest_with_one();
        from_left.forest.attach_window(
            from_left.tabs,
            from_left.win(1),
            from_left.win(2),
            { src: at(-400, 0, 300, 500) },
            false,
        );
        assert.equal(lone(from_left.top, 'left'), 2);
        assert.equal(lone(from_left.top, 'right'), 1);

        const from_right = forest_with_one();
        from_right.forest.attach_window(
            from_right.tabs,
            from_right.win(1),
            from_right.win(2),
            { src: at(1100, 0, 300, 500) },
            false,
        );
        assert.equal(lone(from_right.top, 'left'), 1);
        assert.equal(lone(from_right.top, 'right'), 2);
    });

    test('a window moved in by keyboard from above goes above the window in their new fork', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        forest.attach_window(tabs, win(1), win(3), { src: at(0, -400, 500, 300) }, false);

        const inner = top.left.inner.kind === NodeKind.FORK ? top.left.inner.fork : null;
        assert.ok(inner);
        assert.equal(inner.orientation, Orientation.VERTICAL);
        assert.equal(lone(inner, 'left'), 3);
        assert.equal(lone(inner, 'right'), 1);
    });

    test('nothing is attached to a window that is not in a tree', () => {
        const { forest, tabs, win } = forest_with_one();
        assert.equal(forest.attach_window(tabs, win(9), win(2), AUTO, false), null);
    });

    test('detaching a window of two leaves the other', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);

        assert.equal(forest.detach(tabs, top, 2), top);
        assert.equal(top.right, null);
        assert.equal(fork_of(win(2)), null);
    });

    test('detaching from a nested fork puts the other window in its place, and removes the fork', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        forest.attach_window(tabs, win(1), win(3), AUTO, false);
        const inner = fork_of(win(3))!;

        assert.equal(forest.detach(tabs, inner, 3), top);
        assert.equal(lone(top, 'left'), 1);
        assert.equal(inner.detached, true);
        assert.equal(forest.forks.has(inner), false);
    });

    test('the last window leaving a tree removes it', () => {
        const { forest, tabs, top } = forest_with_one();
        assert.equal(forest.detach(tabs, top, 1), null);
        assert.equal(top.detached, true);
        assert.deepEqual([...forest.trees], []);
    });

    describe('stacks', () => {
        function stacked(focused: number | null = null) {
            const made = forest_with_one(focused);
            const leaf = made.top.left.inner;
            assert.ok(leaf.kind === NodeKind.LEAF);
            const bar = new FakeTabBar();
            leaf.tabbed = true;
            leaf.idx = made.forest.stacks.insert(bar);
            return { ...made, leaf, bar };
        }

        const ids = (leaf: NodeLeaf) => leaf.windows.map(window => window.id);

        test('a window attached to a window in a stack joins the stack', () => {
            const { forest, tabs, top, leaf, updated, win } = stacked();
            assert.equal(forest.attach_window(tabs, win(1), win(2), AUTO, true), top);
            assert.deepEqual(ids(leaf), [1, 2]);
            assert.equal(fork_of(win(2)), top);
            assert.equal(updated.length, 1);
        });

        test('its tab is shown if it has the focus', () => {
            const { forest, tabs, bar, win } = stacked(2);
            forest.attach_window(tabs, win(1), win(2), AUTO, true);
            assert.deepEqual(bar.activated, [2]);
        });

        test('a window leaves a stack of several, which keeps its place', () => {
            const { forest, tabs, top, leaf, win } = stacked();
            forest.attach_window(tabs, win(1), win(2), AUTO, true);
            assert.equal(forest.detach(tabs, top, 2), top);
            assert.deepEqual(ids(leaf), [1]);
            assert.equal(top.left.inner, leaf);
        });

        test('the last window leaving a stack takes its tab bar with it', () => {
            const { forest, tabs, top, bar, win } = stacked();
            forest.attach_fork(top, win(2), false);
            forest.detach(tabs, top, 1);
            assert.equal(lone(top, 'left'), 2);
            assert.equal(bar.destroyed, true);
        });
    });

    test('iter walks every branch of the tree below a fork', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        forest.attach_window(tabs, win(1), win(3), AUTO, false);
        const found = [...forest.iter(top)].filter(n => n.is_leaf()).map(n => n.inner.windows[0]?.id ?? 0);
        assert.deepEqual(
            found.sort((a, b) => a - b),
            [1, 2, 3],
        );
    });

    test('its layout keeps where windows go, and which tab bars need placing', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        const layout = forest.layout(source());

        top.measure(layout, top.area);

        assert.deepEqual(forest.requested.get(1)?.rect, at(0, 0, 500, 500));
        assert.equal(forest.requested.get(2)?.parent, top);
        assert.deepEqual(forest.stack_updates, []);
    });

    test('measuring again keeps each window in its first turn at its latest place, and queues tab bars each time', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        const right = top.right!.inner;
        assert.ok(right.kind === NodeKind.LEAF);
        right.tabbed = true;
        const layout = forest.layout(source());

        top.measure(layout, top.area);
        top.set_ratio(600).measure(layout, top.area);

        assert.deepEqual([...forest.requested.keys()], [1, 2]);
        assert.deepEqual(forest.requested.get(1)?.rect, at(0, 0, 608, 500));
        assert.deepEqual(forest.requested.get(2)?.rect, at(608, 0, 392, 500));
        assert.deepEqual(
            forest.stack_updates.map(([leaf]) => leaf),
            [right, right],
        );
    });

    describe('stacks', () => {
        test('a window attached into a stack without a tab bar is warned about, and not attached', () => {
            const { forest, tabs, top, warnings, win } = forest_with_one();
            const leaf = top.left.inner;
            assert.ok(leaf.kind === NodeKind.LEAF);
            leaf.tabbed = true;

            assert.equal(forest.attach_window(tabs, win(1), win(2), AUTO, true), null);
            assert.equal(warnings.length, 1);
            assert.deepEqual(
                leaf.windows.map(window => window.id),
                [1],
            );
        });
    });

    describe('trees', () => {
        test('a tree is found by its monitor and workspace', () => {
            const { forest, w } = forest_of();
            const a = forest.add_tree(w.get(1)!, at(0, 0, 100, 100), [monitorID(0), workspaceID(0)], true);
            const b = forest.add_tree(w.get(2)!, at(0, 0, 100, 100), [monitorID(1), workspaceID(1)], false);

            assert.equal(forest.find_tree([monitorID(0), workspaceID(0)]), a);
            assert.equal(forest.find_tree([monitorID(1), workspaceID(1)]), b);
            assert.equal(forest.find_tree([monitorID(1), workspaceID(0)]), null);
            assert.equal(b.on_primary_display, false);
        });

        test('a tree on a workspace that does not exist is put on the active one', () => {
            const { forest, w } = forest_of();
            const tree = forest.add_tree(w.get(1)!, at(0, 0, 100, 100), [monitorID(0), workspaceID(5)], true);
            assert.equal(tree.root.workspace, 0);
        });

        test('moving in shrinks every tree from each edge, except the smart-gapped ones', () => {
            const { forest, w } = forest_of();
            const a = forest.add_tree(w.get(1)!, at(0, 0, 100, 100), [monitorID(0), workspaceID(0)], true).root;
            const b = forest.add_tree(w.get(2)!, at(0, 0, 100, 100), [monitorID(1), workspaceID(0)], false).root;
            b.smart_gapped = true;

            forest.move_in(8);

            assert.deepEqual(a.area, at(8, 8, 84, 84));
            assert.deepEqual(b.area, at(0, 0, 100, 100));
        });

        test('the lone trees are those of one window, with their monitors', () => {
            const { forest, tabs, w } = forest_of();
            forest.add_tree(w.get(1)!, at(0, 0, 100, 100), [monitorID(0), workspaceID(0)], true);
            const b = forest.add_tree(w.get(2)!, at(0, 0, 100, 100), [monitorID(1), workspaceID(0)], false).root;
            forest.attach_window(tabs, w.get(1)!, w.get(3)!, AUTO, false);

            assert.deepEqual([...forest.lone_trees()], [[b, 1]]);
        });
    });

    describe('the links back up the trees', () => {
        const scan_fork_of = (forest: Forest, window: number) =>
            [...forest.forks].find(f => f.left.has(window) || f.right?.has(window)) ?? null;

        const scan_parent_of = (forest: Forest, child: Fork) =>
            [...forest.forks].find(f => f.left.is_fork(child) || f.right?.is_fork(child)) ?? null;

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
                const { forest, tabs, w } = forest_of();
                const all = [...w.values()];
                const layout = forest.layout(source(20));

                for (let step = 0; step < 300; step++) {
                    const tiled = all.filter(each => scan_fork_of(forest, each.id) !== null);
                    const untiled = all.filter(each => !tiled.includes(each));
                    const win = pick(tiled);
                    const fork = win === undefined ? null : scan_fork_of(forest, win.id);

                    switch (Math.floor(next() * 9)) {
                        case 0:
                        case 1: {
                            const add = pick(untiled);
                            if (add === undefined) break;
                            if (win === undefined || next() < 0.1) {
                                const id: MonitorWorkspaceID = [monitorID(0), workspaceID(Math.floor(next() * 2))];
                                if (!forest.find_tree(id)) forest.add_tree(add, at(0, 0, 1000, 500), id, true);
                            } else {
                                const place = pick([AUTO, { orientation: Orientation.VERTICAL, swap: next() < 0.5 }])!;
                                forest.attach_window(tabs, win, add, place, next() < 0.5);
                            }
                            break;
                        }
                        case 2:
                            if (fork && win !== undefined) forest.detach(tabs, fork, win.id);
                            break;
                        case 3: {
                            const side = fork && win !== undefined ? fork.find_branch(win.id) : null;
                            if (!side?.is_leaf() || side.inner.tabbed) break;
                            side.inner.tabbed = true;
                            side.inner.idx = forest.stacks.insert(new FakeTabBar());
                            fork!.measure(layout, fork!.area);
                            break;
                        }
                        case 4: {
                            const side = fork && win !== undefined ? fork.find_branch(win.id) : null;
                            if (!side?.is_leaf() || !side.inner.tabbed || side.inner.windows.length < 2) break;
                            side.inner.remove(tabs, win!.id);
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
                            const other_fork = other === undefined ? null : scan_fork_of(forest, other.id);
                            if (!fork || !other_fork || win === undefined || other === undefined || win === other)
                                break;
                            const a = fork.replace_window(tabs, win, other);
                            const b = other_fork.replace_window(tabs, other, win);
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
                            if (fork) fork.measure(layout, fork.area);
                            break;
                    }

                    for (const window of all) {
                        assert.equal(fork_of(window), scan_fork_of(forest, window.id), `seed ${seed}, step ${step}`);
                    }
                    for (const each of forest.forks) {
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
