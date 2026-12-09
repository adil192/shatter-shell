import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ShatterWindow } from '../src/core/shatter_window.js';
import type { TabBars } from '../src/core/tree/node.js';

import { NodeLeaf } from '../src/core/tree/node.js';
import { FakeTabBar } from './fake_tree.js';

function window(id: number): ShatterWindow {
    return { id, leaf: null, minimum_size: () => [0, 0], frame: () => Mtk.Rectangle.new(0, 0, 0, 0) };
}

const a = window(1);
const b = window(2);
const c = window(3);
const d = window(4);

function counting(): TabBars & { count: number } {
    return {
        count: 0,
        update_stack() {
            this.count += 1;
        },
    };
}

function three(): NodeLeaf {
    const leaf = new NodeLeaf(a);
    leaf.insert(null, b, true);
    leaf.insert(null, c, true);
    return leaf;
}

const ids = (leaf: NodeLeaf) => leaf.windows.map(window => window.id);

describe('Node', () => {
    test('a window is a leaf of one window, without tabs', () => {
        const leaf = new NodeLeaf(a);
        assert.equal(leaf.has(a.id), true);
        assert.equal(leaf.has(b.id), false);
        assert.equal(leaf.tabbed, false);
        assert.equal(leaf.lone_window(), a);
    });

    test('a tabbed leaf holds its windows in a stack, and has no lone window', () => {
        const leaf = new NodeLeaf(a);
        leaf.give_tabs(() => new FakeTabBar());
        leaf.insert(null, b, true);
        assert.equal(leaf.has(b.id) && leaf.tabbed, true);
        assert.equal(leaf.lone_window(), null);
    });

    test('has tabs exactly while it has a bar, which goes with its tabs', () => {
        const leaf = new NodeLeaf(a);
        const bar = new FakeTabBar();
        leaf.give_tabs(() => bar);
        leaf.give_tabs(() => new FakeTabBar());
        assert.equal(leaf.bar, bar);

        leaf.take_tabs();
        assert.equal(leaf.tabbed, false);
        assert.equal(leaf.bar, null);
        assert.equal(bar.destroyed, true);
    });
});

describe('NodeLeaf', () => {
    test('starts with its one window, shown', () => {
        const leaf = new NodeLeaf(a);
        assert.deepEqual(ids(leaf), [a.id]);
        assert.equal(leaf.active, a);
        assert.equal(leaf.prev_active, null);
    });

    test('inserts at either end, behind the window that is shown', () => {
        const leaf = new NodeLeaf(a);
        const tabs = counting();
        leaf.insert(tabs, b, true);
        leaf.insert(tabs, c, false);
        assert.deepEqual(ids(leaf), [c.id, a.id, b.id]);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 2);
    });

    test('finds where a window is, or null', () => {
        const leaf = three();
        assert.equal(leaf.find(b.id), 1);
        assert.equal(leaf.find(d.id), null);
    });

    test('activating a window shows it and remembers the one shown before', () => {
        const leaf = three();
        const tabs = counting();
        leaf.activate(tabs, c.id);
        assert.equal(leaf.active, c);
        assert.equal(leaf.prev_active, a);
        assert.equal(tabs.count, 1);
    });

    test('activating the window that is shown keeps the one before', () => {
        const leaf = three();
        leaf.activate(null, c.id);
        leaf.activate(null, c.id);
        assert.equal(leaf.prev_active, a);
    });

    test('activating a window the leaf does not hold changes nothing', () => {
        const leaf = three();
        const tabs = counting();
        leaf.activate(tabs, d.id);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 0);
    });

    test('removing a window that is not shown keeps the one that is', () => {
        const leaf = three();
        const tabs = counting();
        assert.equal(leaf.remove(tabs, b.id), 1);
        assert.deepEqual(ids(leaf), [a.id, c.id]);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 1);
    });

    test('removing a window the leaf does not hold returns null', () => {
        const leaf = three();
        assert.equal(leaf.remove(null, d.id), null);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
    });

    test('removing the shown window returns to the one shown before', () => {
        const leaf = three();
        leaf.activate(null, c.id);
        leaf.remove(null, c.id);
        assert.equal(leaf.active, a);
        assert.equal(leaf.prev_active, null);
    });

    test('removing the shown window without one before shows the one now in its place', () => {
        const leaf = three();
        leaf.activate(null, b.id);
        leaf.remove(null, a.id);
        leaf.remove(null, b.id);
        assert.deepEqual(ids(leaf), [c.id]);
        assert.equal(leaf.active, c);
    });

    test('removing the last tab while it is shown shows the tab before it', () => {
        const leaf = new NodeLeaf(c);
        leaf.insert(null, a, false);
        leaf.insert(null, b, true);
        leaf.activate(null, b.id);
        leaf.remove(null, c.id);
        leaf.remove(null, b.id);
        assert.deepEqual(ids(leaf), [a.id]);
        assert.equal(leaf.active, a);
    });

    test('removing the window shown before forgets it', () => {
        const leaf = three();
        leaf.activate(null, c.id);
        leaf.remove(null, a.id);
        assert.equal(leaf.prev_active, null);
    });

    test('replacing the shown window shows the new one in its place', () => {
        const leaf = three();
        const tabs = counting();
        leaf.replace(tabs, a.id, d);
        assert.deepEqual(ids(leaf), [d.id, b.id, c.id]);
        assert.equal(leaf.active, d);
        assert.equal(tabs.count, 1);
    });

    test('replacing the window shown before remembers the new one instead', () => {
        const leaf = three();
        leaf.activate(null, b.id);
        leaf.replace(null, a.id, d);
        assert.equal(leaf.prev_active, d);
    });

    test('replacing a window with itself changes nothing', () => {
        const leaf = three();
        leaf.replace(null, b.id, b);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
        assert.equal(leaf.active, a);
    });

    test('replacing a window the leaf does not hold changes nothing', () => {
        const leaf = three();
        const tabs = counting();
        leaf.replace(tabs, d.id, b);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
        assert.equal(tabs.count, 0);
    });

    test('moving a tab swaps it with its neighbour and keeps the shown window', () => {
        const leaf = three();
        const tabs = counting();
        assert.equal(leaf.move_right(tabs, a.id), true);
        assert.deepEqual(ids(leaf), [b.id, a.id, c.id]);
        assert.equal(leaf.move_left(tabs, c.id), true);
        assert.deepEqual(ids(leaf), [b.id, c.id, a.id]);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 2);
    });

    test('moving a tab past either end takes it out of the leaf', () => {
        const leaf = three();
        assert.equal(leaf.move_left(null, a.id), false);
        assert.deepEqual(ids(leaf), [b.id, c.id]);
        assert.equal(leaf.move_right(null, c.id), false);
        assert.deepEqual(ids(leaf), [b.id]);
    });
});
