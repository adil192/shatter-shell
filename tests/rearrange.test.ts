import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Fork } from '../src/core/tree/fork.js';
import { Leaf } from '../src/core/tree/leaf.js';
import { Orientation } from '../src/core/tree/orientation.js';
import { Direction } from '../src/core/tree/placement.js';
import * as rearrange from '../src/core/tree/rearrange.js';
import { AUTO, FakeTabBar, fork_of, forest_with_one, lone } from './fake_tree.js';

/** A root fork with a stack of 1, 2 and 3 on the left, and 4 on the right */
function stacked() {
    const made = forest_with_one();
    const { forest, top, win } = made;
    forest.attach_window(win(1), win(4), AUTO, false);
    win(1).leaf!.create_tab_bar(() => new FakeTabBar());
    forest.attach_window(win(1), win(2), AUTO, true);
    forest.attach_window(win(1), win(3), AUTO, true);
    const stack = top.left;
    assert.ok(stack.is_leaf());
    return { ...made, stack };
}

/** A root fork that holds only a stack of 1 and 2 */
function lone_stack() {
    const made = forest_with_one();
    const { forest, top, win } = made;
    win(1).leaf!.create_tab_bar(() => new FakeTabBar());
    forest.attach_window(win(1), win(2), AUTO, true);
    const stack = top.left;
    assert.ok(stack.is_leaf());
    return { ...made, stack };
}

const ids = (leaf: Leaf) => leaf.windows.map(window => window.id);

describe('moving in a stack', () => {
    test('left and right move a tab past its neighbour, and keep it in the stack', () => {
        const { forest, stack, win } = stacked();

        assert.equal(
            rearrange.move_in_stack(forest, stack, win(2), Direction.Right, false, () => {}),
            false,
        );
        assert.deepEqual(ids(stack), [1, 3, 2]);

        assert.equal(
            rearrange.move_in_stack(forest, stack, win(2), Direction.Left, false, () => {}),
            false,
        );
        assert.deepEqual(ids(stack), [1, 2, 3]);
    });

    test('a tab at the end leaves to that side, into a new fork with the stack', () => {
        const { forest, top, stack, win } = stacked();

        assert.equal(
            rearrange.move_in_stack(forest, stack, win(1), Direction.Left, false, () => {}),
            true,
        );

        const turned = top.left;
        assert.ok(turned instanceof Fork);
        assert.equal(lone(turned, 'left'), 1);
        assert.equal(turned.right, stack);
        assert.equal(turned.orientation, Orientation.HORIZONTAL);
        assert.deepEqual(ids(stack), [2, 3]);
        assert.equal(fork_of(win(1)), turned);
    });

    test('up and down always leave, above or below the stack', () => {
        const { forest, top, stack, win } = stacked();

        assert.equal(
            rearrange.move_in_stack(forest, stack, win(2), Direction.Down, false, () => {}),
            true,
        );

        const turned = top.left;
        assert.ok(turned instanceof Fork);
        assert.equal(turned.left, stack);
        assert.equal(lone(turned, 'right'), 2);
        assert.equal(turned.orientation, Orientation.VERTICAL);
    });

    test('a tab asked to leave leaves from the middle of the stack too', () => {
        const { forest, top, stack, win } = stacked();

        assert.equal(
            rearrange.move_in_stack(forest, stack, win(2), Direction.Right, true, () => {}),
            true,
        );

        const turned = top.left;
        assert.ok(turned instanceof Fork);
        assert.equal(turned.left, stack);
        assert.equal(lone(turned, 'right'), 2);
        assert.deepEqual(ids(stack), [1, 3]);
    });
    test('runs before_leave only when the window leaves, before it goes beside the stack', () => {
        const { forest, top, stack, win } = stacked();
        const calls: Array<boolean> = [];
        const before_leave = () => calls.push(top.left === stack);

        rearrange.move_in_stack(forest, stack, win(2), Direction.Right, false, before_leave);
        assert.deepEqual(calls, []);

        rearrange.move_in_stack(forest, stack, win(2), Direction.Right, false, before_leave);
        assert.deepEqual(calls, [true]);
    });
});

describe('putting a window beside a stack', () => {
    test('beside a stack alone in its tree, the window takes the other branch of the root', () => {
        const before = lone_stack();
        before.stack.remove(2);
        rearrange.put_beside_stack(before.forest, before.stack, before.win(2), Direction.Up);
        assert.equal(lone(before.top, 'left'), 2);
        assert.equal(before.top.right, before.stack);
        assert.equal(before.top.orientation, Orientation.VERTICAL);

        const after = lone_stack();
        after.stack.remove(2);
        rearrange.put_beside_stack(after.forest, after.stack, after.win(2), Direction.Right);
        assert.equal(after.top.left, after.stack);
        assert.equal(lone(after.top, 'right'), 2);
        assert.equal(after.top.orientation, Orientation.HORIZONTAL);
    });

    test('beside a stack with a sibling, the window shares a new fork with the stack', () => {
        const { forest, top, win } = forest_with_one();
        forest.attach_window(win(1), win(4), AUTO, false);
        win(4).leaf!.create_tab_bar(() => new FakeTabBar());
        const stack = top.right;
        assert.ok(stack?.is_leaf());

        rearrange.put_beside_stack(forest, stack, win(5), Direction.Left);

        const turned = top.right;
        assert.ok(turned instanceof Fork);
        assert.equal(lone(turned, 'left'), 5);
        assert.equal(turned.right, stack);
        assert.equal(lone(top, 'left'), 1);
    });
});
