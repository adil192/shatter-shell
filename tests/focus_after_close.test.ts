import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Leaf } from '../src/core/tree/leaf.js';
import { focus_after_close } from '../src/core/windows/focus_after_close.js';
import { FakeTabBar, FakeWindow } from './fake_tree.js';

const a = new FakeWindow(1);
const b = new FakeWindow(2);
const other = new FakeWindow(9);

/** A tabbed leaf of `windows`, showing the first, whose windows know it */
function tabs(...windows: Array<FakeWindow>): Leaf {
    const leaf = new Leaf(windows[0]!);
    for (const window of windows.slice(1)) leaf.insert(window, true);
    leaf.create_tab_bar(() => new FakeTabBar());
    leaf.activate(windows[0]!.id);
    for (const window of windows) window.leaf = leaf;
    return leaf;
}

describe('focus_after_close', () => {
    test('with nothing focused, the focus is left alone', () => {
        assert.equal(focus_after_close(tabs(a, b), 3, null), null);
    });

    test('a stack that keeps its tabs takes the focus back from a window outside it', () => {
        const leaf = tabs(a, b);
        other.leaf = null;
        assert.equal(focus_after_close(leaf, 3, other), a);
    });

    test('a stack that keeps its tabs leaves the focus on a window in it', () => {
        const leaf = tabs(a, b);
        assert.equal(focus_after_close(leaf, 3, b), null);
    });

    test('a stack left with one window without tabs gives it the focus', () => {
        const leaf = tabs(a);
        leaf.destroy_tab_bar();
        assert.equal(focus_after_close(leaf, 3, other), a);
    });

    test('unless it already has the focus, or it is the closed window', () => {
        const leaf = tabs(a);
        leaf.destroy_tab_bar();
        assert.equal(focus_after_close(leaf, 3, a), null);
        assert.equal(focus_after_close(leaf, 1, other), null);
    });
});
