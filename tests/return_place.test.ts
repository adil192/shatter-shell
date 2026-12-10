import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { AUTO, FakeTabBar, forest_with_one, fork_of, lone } from './fake_tree.js';

/** Minimizes a window as GNOME code does: remember its place, then let the tree go of it */
function minimize(made: ReturnType<typeof forest_with_one>, id: number): boolean {
    const window = made.win(id);
    const fork = window.leaf?.parent ?? null;
    if (!window.remember_return()) return false;
    made.forest.detach(fork!, id);
    return true;
}

describe('the place a minimized window returns to', () => {
    test("a window that isn't tiled has none", () => {
        const made = forest_with_one();
        assert.equal(made.win(5).remember_return(), false);
        assert.equal(made.win(5).take_return(), null);
    });

    test('a window beside another goes back to its side of the fork', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        const top = made.top;

        assert.equal(minimize(made, 1), true);
        assert.deepEqual(made.win(1).take_return(), { fork: top, left: true });
    });

    test('the right side is remembered as not left', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        minimize(made, 2);
        assert.deepEqual(made.win(2).take_return(), { fork: made.top, left: false });
    });

    test('the last window of a tree has no place to go back to, as its tree is gone', () => {
        const made = forest_with_one();
        minimize(made, 1);
        assert.equal(made.win(1).take_return(), null);
    });

    test('the place is forgotten once taken', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        minimize(made, 2);
        made.win(2).take_return();
        assert.equal(made.win(2).take_return(), null);
    });

    test('a window of a stack goes back to the stack while it has tabs', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.win(1).leaf!.create_tab_bar(() => new FakeTabBar());
        const stack = made.win(1).leaf!;
        stack.insert(made.win(3), true);
        made.win(3).leaf = stack;

        minimize(made, 3);
        assert.deepEqual(made.win(3).take_return(), { fork: made.top, tabs: stack });
    });

    test('not once the stack lost its tabs', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.win(1).leaf!.create_tab_bar(() => new FakeTabBar());
        const stack = made.win(1).leaf!;
        stack.insert(made.win(3), true);
        made.win(3).leaf = stack;

        minimize(made, 3);
        stack.destroy_tab_bar();
        assert.equal(made.win(3).take_return(), null);
    });

    test('not once its fork left the tree', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.forest.attach_window(made.win(2), made.win(3), AUTO, false);
        const fork = made.win(3).leaf!.parent!;
        assert.notEqual(fork, made.top);

        minimize(made, 3);
        // Window 2 leaves too, so its fork folds into the root
        minimize(made, 2);
        assert.equal(fork.detached, true);
        assert.equal(made.win(3).take_return(), null);
    });

    test("a tab goes back to its stack after the stack's fork folded into its parent", () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.forest.attach_window(made.win(2), made.win(3), AUTO, false);
        const fork = made.win(2).leaf!.parent!;
        made.win(2).leaf!.create_tab_bar(() => new FakeTabBar());
        const stack = made.win(2).leaf!;
        stack.insert(made.win(4), true);
        made.win(4).leaf = stack;

        minimize(made, 4);
        // Window 3 leaves, so the stack's fork folds into the root
        minimize(made, 3);
        assert.equal(fork.detached, true);
        assert.deepEqual(made.win(4).take_return(), { fork: made.top, tabs: stack });
    });
});

describe('an unminimized window going back', () => {
    test('takes its left side of the fork again, and the fork is the one to lay out', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        minimize(made, 1);

        assert.equal(made.forest.return_window(made.win(1)), made.top);
        assert.equal(lone(made.top, 'left'), 1);
        assert.equal(lone(made.top, 'right'), 2);
        assert.equal(made.win(1).leaf?.parent, made.top);
    });

    test('takes its right side of the fork again', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        minimize(made, 2);

        assert.equal(made.forest.return_window(made.win(2)), made.top);
        assert.equal(lone(made.top, 'left'), 1);
        assert.equal(lone(made.top, 'right'), 2);
    });

    test('next to a fork that now holds two windows, splits off a fork for them', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        minimize(made, 1);
        made.forest.attach_window(made.win(2), made.win(3), AUTO, false);

        assert.equal(made.forest.return_window(made.win(1)), made.top);
        assert.equal(lone(made.top, 'left'), 1);
        const rest = fork_of(made.win(2));
        assert.equal(fork_of(made.win(3)), rest);
        assert.equal(rest?.parent, made.top);
    });

    test('goes back to the end of its stack, as the shown tab', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.win(1).leaf!.create_tab_bar(() => new FakeTabBar());
        const stack = made.win(1).leaf!;
        stack.insert(made.win(3), false);
        minimize(made, 3);

        assert.equal(made.forest.return_window(made.win(3)), made.top);
        assert.deepEqual(
            stack.windows.map(window => window.id),
            [1, 3],
        );
        assert.equal(stack.active.id, 3);
        assert.equal(made.win(3).leaf, stack);
    });

    test('without a place, stays out of the tree and leaves nothing to lay out', () => {
        const made = forest_with_one();
        minimize(made, 1);

        assert.equal(made.forest.return_window(made.win(1)), null);
        assert.equal(made.win(1).leaf, null);
    });
});
