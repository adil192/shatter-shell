import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { AUTO, FakeTabBar, forest_with_one } from './fake_tree.js';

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
        made.top.create_stack(1, () => new FakeTabBar());
        const stack = made.win(1).leaf!;
        stack.insert(made.win(3), true);
        made.win(3).leaf = stack;

        minimize(made, 3);
        assert.deepEqual(made.win(3).take_return(), { fork: made.top, tabs: stack });
    });

    test('not once the stack lost its tabs', () => {
        const made = forest_with_one();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.top.create_stack(1, () => new FakeTabBar());
        const stack = made.win(1).leaf!;
        stack.insert(made.win(3), true);
        made.win(3).leaf = stack;

        minimize(made, 3);
        stack.take_tabs();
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
});
