import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Fork } from '../src/core/tree/fork.js';
import type { MoveBy } from '../src/core/tree/placement.js';

import { monitorID, workspaceID, type MonitorWorkspaceID } from '../src/core/common/ids.js';
import { Side } from '../src/core/geom.js';
import { Forest } from '../src/core/tree/forest.js';
import { Leaf } from '../src/core/tree/leaf.js';
import { Orientation } from '../src/core/tree/orientation.js';
import { Direction } from '../src/core/tree/placement.js';
import * as rearrange from '../src/core/tree/rearrange.js';
import { AUTO, at, fork_of, forest_of, forest_with_one, layout_of, lone, FakeTabBar } from './fake_tree.js';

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
        assert.equal(top.left.is_leaf(), false);
        const inner = top.left && !top.left.is_leaf() ? top.left : null;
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

        const inner = top.right && !top.right.is_leaf() ? top.right : null;
        assert.ok(inner);
        assert.equal(inner.orientation, Orientation.VERTICAL);
        assert.equal(lone(inner, 'left'), 3);
        assert.equal(lone(inner, 'right'), 2);
    });

    test('a window moved in by keyboard goes on the side of a lone window it came from', () => {
        const from_left = forest_with_one();
        from_left.forest.attach_window(from_left.win(1), from_left.win(2), { src: at(-400, 0, 300, 500) }, false);
        assert.equal(lone(from_left.top, 'left'), 2);
        assert.equal(lone(from_left.top, 'right'), 1);

        const from_right = forest_with_one();
        from_right.forest.attach_window(from_right.win(1), from_right.win(2), { src: at(1100, 0, 300, 500) }, false);
        assert.equal(lone(from_right.top, 'left'), 1);
        assert.equal(lone(from_right.top, 'right'), 2);
    });

    test('a window moved in by keyboard from above goes above the window in their new fork', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        forest.attach_window(win(1), win(3), { src: at(0, -400, 500, 300) }, false);

        const inner = top.left && !top.left.is_leaf() ? top.left : null;
        assert.ok(inner);
        assert.equal(inner.orientation, Orientation.VERTICAL);
        assert.equal(lone(inner, 'left'), 3);
        assert.equal(lone(inner, 'right'), 1);
    });

    test('nothing is attached to a window that is not in a tree', () => {
        const { forest, win } = forest_with_one();
        assert.equal(forest.attach_window(win(9), win(2), AUTO, false), null);
    });

    test('detaching a window of two leaves the other', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);

        assert.equal(forest.detach(top, 2), top);
        assert.equal(top.right, null);
        assert.equal(fork_of(win(2)), null);
    });

    test('detaching from a nested fork puts the other window in its place, and removes the fork', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        forest.attach_window(win(1), win(3), AUTO, false);
        const inner = fork_of(win(3))!;

        assert.equal(forest.detach(inner, 3), top);
        assert.equal(lone(top, 'left'), 1);
        assert.equal(inner.detached, true);
        assert.equal(forest.forks().includes(inner), false);
    });

    describe('the windows that stay keep their arrangement', () => {
        /** On a wide screen, window 1 on the left, and 2 above 3 on the right, 2 taking 30% of the height */
        function one_beside_two() {
            const made = forest_of();
            const win = (id: number) => made.w.get(id)!;
            const top = made.forest.add_tree(win(1), at(0, 0, 1600, 1200), [monitorID(0), workspaceID(0)], true).root;
            made.forest.attach_window(win(1), win(2), AUTO, false);
            made.forest.attach_window(win(2), win(3), { side: Side.BOTTOM }, false);
            const right = fork_of(win(3))!;
            right.set_ratio(right.length() * 0.3);
            assert.equal(right.length_left, 360);
            return { forest: made.forest, top, right, win };
        }

        test('the lone window of one side leaving gives the tree the other side, lined up and split as it was', () => {
            const { forest, top, right } = one_beside_two();
            assert.equal(right.orientation, Orientation.VERTICAL);

            assert.equal(forest.detach(top, 1), top);

            assert.equal(top.orientation, Orientation.VERTICAL);
            assert.equal(lone(top, 'left'), 2);
            assert.equal(lone(top, 'right'), 3);
            assert.equal(top.length_left, 360);
            assert.equal(right.detached, true);
        });

        test('likewise when the lone window is on the right', () => {
            const { forest, top } = one_beside_two();
            top.swap_branches();

            forest.detach(top, 1);

            assert.equal(top.orientation, Orientation.VERTICAL);
            assert.equal(lone(top, 'left'), 2);
            assert.equal(lone(top, 'right'), 3);
        });

        test('a window leaving a nested fork leaves its parent lined up as it was', () => {
            // The tree is turned to put 1 above 2 and 3, though the screen is wide
            const { forest, top, win } = forest_with_one();
            forest.attach_window(win(1), win(2), AUTO, false);
            forest.attach_window(win(2), win(3), AUTO, false);
            top.set_orientation(Orientation.VERTICAL);

            assert.equal(forest.detach(fork_of(win(2))!, 2), top);

            assert.equal(top.orientation, Orientation.VERTICAL);
            assert.equal(lone(top, 'right'), 3);
        });

        test('a window put back where it left, as after minimizing it, gives back the layout from before', () => {
            for (const on_left of [true, false]) {
                const { forest, top, win } = one_beside_two();
                if (!on_left) top.swap_branches();

                forest.detach(top, 1);
                forest.attach_fork(top, win(1), on_left);

                assert.equal(top.orientation, Orientation.HORIZONTAL);
                assert.equal(top.length_left, top.length() / 2);
                assert.equal(lone(top, on_left ? 'left' : 'right'), 1, `on the left: ${on_left}`);
                const sides = fork_of(win(2))!;
                assert.notEqual(sides, top);
                assert.equal(sides.parent, top);
                assert.equal(sides.orientation, Orientation.VERTICAL);
                assert.equal(lone(sides, 'left'), 2);
                assert.equal(lone(sides, 'right'), 3);
                assert.equal(sides.length_left, Math.round(0.3 * sides.length()));
            }
        });

        test('a tree left with one window still turns to fit its screen, for the window that joins it next', () => {
            const { forest, top, win } = forest_with_one();
            forest.attach_window(win(1), win(2), AUTO, false);
            top.set_orientation(Orientation.VERTICAL);

            forest.detach(top, 2);
            assert.equal(top.orientation, Orientation.HORIZONTAL);
        });
    });

    test('the last window leaving a tree removes it', () => {
        const { forest, top } = forest_with_one();
        assert.equal(forest.detach(top, 1), null);
        assert.equal(top.detached, true);
        assert.deepEqual([...forest.trees], []);
    });

    test('iter goes through both sides of a fork before the forks below it', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        forest.attach_window(win(2), win(3), AUTO, false);
        forest.attach_window(win(1), win(4), AUTO, false);
        const name = (n: ReturnType<typeof forest.iter> extends Iterable<infer N> ? N : never) =>
            n.is_leaf() ? String(n.windows[0]?.id) : 'fork';

        assert.deepEqual([...forest.iter(top)].map(name), ['fork', 'fork', '2', '3', '1', '4']);
    });

    describe('stacks', () => {
        function stacked(focused: number | null = null) {
            const made = forest_with_one(focused);
            const leaf = made.top.left;
            assert.ok(leaf.is_leaf());
            const bar = new FakeTabBar();
            leaf.create_tab_bar(() => bar);
            return { ...made, leaf, bar };
        }

        const ids = (leaf: Leaf) => leaf.windows.map(window => window.id);

        test('a window attached to a window in a stack joins the stack', () => {
            const { forest, top, leaf, bar, win } = stacked();
            assert.equal(forest.attach_window(win(1), win(2), AUTO, true), top);
            assert.deepEqual(ids(leaf), [1, 2]);
            assert.equal(fork_of(win(2)), top);
            assert.equal(bar.redraws, 1);
        });

        test('its tab is shown if it has the focus', () => {
            const { forest, leaf, win } = stacked(2);
            forest.attach_window(win(1), win(2), AUTO, true);
            assert.equal(leaf.active.id, 2);
        });

        test('its tab stays hidden if it lacks the focus', () => {
            const { forest, leaf, win } = stacked();
            forest.attach_window(win(1), win(2), AUTO, true);
            assert.equal(leaf.active.id, 1);
        });

        test('a window leaves a stack of several, which keeps its place', () => {
            const { forest, top, leaf, win } = stacked();
            forest.attach_window(win(1), win(2), AUTO, true);
            assert.equal(forest.detach(top, 2), top);
            assert.deepEqual(ids(leaf), [1]);
            assert.equal(top.left, leaf);
        });

        test('the last window leaving a stack takes its tab bar with it', () => {
            const { forest, top, bar, win } = stacked();
            forest.attach_fork(top, win(2), false);
            forest.detach(top, 1);
            assert.equal(lone(top, 'left'), 2);
            assert.equal(bar.destroyed, true);
        });
    });

    test('iter walks every branch of the tree below a fork', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(2), AUTO, false);
        forest.attach_window(win(1), win(3), AUTO, false);
        const found = [...forest.iter(top)].filter(n => n.is_leaf()).map(n => n.windows[0]?.id ?? 0);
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
            const { forest, w } = forest_of();
            forest.add_tree(w.get(1)!, at(0, 0, 100, 100), [monitorID(0), workspaceID(0)], true);
            const b = forest.add_tree(w.get(2)!, at(0, 0, 100, 100), [monitorID(1), workspaceID(0)], false).root;
            forest.attach_window(w.get(1)!, w.get(3)!, AUTO, false);

            assert.deepEqual([...forest.lone_trees()], [[b, 1]]);
        });
    });

    describe('the links back up the trees', () => {
        const scan_fork_of = (forest: Forest, window: number) =>
            forest.forks().find(f => f.left.has(window) || f.right?.has(window)) ?? null;

        const scan_parent_of = (forest: Forest, child: Fork) =>
            forest.forks().find(f => f.left === child || f.right === child) ?? null;

        function random(seed: number) {
            return () => {
                seed = (seed + 0x6d2b79f5) | 0;
                let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        }

        test('agree with walking the trees, through random attaches, detaches, tabs, tab moves and swaps', () => {
            for (let seed = 1; seed <= 40; seed++) {
                const next = random(seed);
                const pick = <T>(items: Array<T>): T | undefined => items[Math.floor(next() * items.length)];
                const { forest, w } = forest_of();
                const all = [...w.values()];
                const layout = layout_of(20);

                for (let step = 0; step < 300; step++) {
                    const tiled = all.filter(each => scan_fork_of(forest, each.id) !== null);
                    const untiled = all.filter(each => !tiled.includes(each));
                    const win = pick(tiled);
                    const fork = win === undefined ? null : scan_fork_of(forest, win.id);

                    switch (Math.floor(next() * 10)) {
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
                            if (fork && win !== undefined) forest.detach(fork, win.id);
                            break;
                        case 3: {
                            const side = fork && win !== undefined ? fork.find_branch(win.id) : null;
                            if (!side?.is_leaf() || side.tabbed) break;
                            side.create_tab_bar(() => new FakeTabBar());
                            fork!.lay_out(layout, fork!.area);
                            break;
                        }
                        case 4: {
                            const side = fork && win !== undefined ? fork.find_branch(win.id) : null;
                            if (!side?.is_leaf() || !side.tabbed || side.windows.length < 2) break;
                            side.remove(win!.id);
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
                        case 9: {
                            const side = fork && win !== undefined ? fork.find_branch(win.id) : null;
                            if (!side?.is_leaf() || !side.tabbed || side.windows.length < 2) break;
                            const direction = pick([Direction.Left, Direction.Up, Direction.Right, Direction.Down])!;
                            rearrange.move_in_stack(forest, side, win!, direction, next() < 0.2, () => {});
                            break;
                        }
                    }

                    for (const window of all) {
                        assert.equal(fork_of(window), scan_fork_of(forest, window.id), `seed ${seed}, step ${step}`);
                        const leaves = forest.forks().filter(f => f.find_branch(window.id) !== null);
                        assert.ok(leaves.length <= 1, `seed ${seed}, step ${step}: window ${window.id} in two leaves`);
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
