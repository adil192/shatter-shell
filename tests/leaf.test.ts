import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { TabBar } from '../src/core/tree/tab_bar.js';
import type { ShatterWindow } from '../src/core/windows/shatter_window.js';

import { Leaf } from '../src/core/tree/leaf.js';
import { FakeTabBar, FakeWindow } from './fake_tree.js';

function window(id: number): ShatterWindow {
    return new FakeWindow(id);
}

const a = window(1);
const b = window(2);
const c = window(3);
const d = window(4);

function counting(): TabBar & { count: number } {
    return {
        count: 0,
        redraw() {
            this.count += 1;
        },
        destroy() {},
    };
}

function three(): Leaf {
    const leaf = new Leaf(a);
    leaf.insert(b, true);
    leaf.insert(c, true);
    return leaf;
}

const ids = (leaf: Leaf) => leaf.windows.map(window => window.id);

describe('Node', () => {
    test('a window is a leaf of one window, without tabs', () => {
        const leaf = new Leaf(a);
        assert.equal(leaf.is_leaf(), true);
        assert.equal(leaf.has(a.id), true);
        assert.equal(leaf.has(b.id), false);
        assert.equal(leaf.tabbed, false);
        assert.equal(leaf.active, a);
    });

    test('a tabbed leaf holds its windows in a stack', () => {
        const leaf = new Leaf(a);
        leaf.create_tab_bar(counting);
        leaf.insert(b, true);
        assert.equal(leaf.tabbed, true);
        assert.deepEqual(ids(leaf), [a.id, b.id]);
    });

    test('has tabs exactly while it has a bar, which goes with its tabs', () => {
        const leaf = new Leaf(a);
        const bar = new FakeTabBar();
        leaf.create_tab_bar(() => bar);
        leaf.create_tab_bar(() => new FakeTabBar());
        assert.equal(leaf.tab_bar, bar);

        leaf.destroy_tab_bar();
        assert.equal(leaf.tabbed, false);
        assert.equal(leaf.tab_bar, null);
        assert.equal(bar.destroyed, true);
    });
});

describe('Leaf', () => {
    test('starts with its one window, shown', () => {
        const leaf = new Leaf(a);
        assert.deepEqual(ids(leaf), [a.id]);
        assert.equal(leaf.active, a);
        assert.equal(leaf.prev_active, null);
    });

    test('inserts at either end, behind the window that is shown', () => {
        const leaf = new Leaf(a);
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        leaf.insert(b, true);
        leaf.insert(c, false);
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
        leaf.create_tab_bar(() => tabs);
        leaf.activate(c.id);
        assert.equal(leaf.active, c);
        assert.equal(leaf.prev_active, a);
        assert.equal(tabs.count, 1);
    });

    test('activating the window that is shown keeps the one before', () => {
        const leaf = three();
        leaf.activate(c.id);
        leaf.activate(c.id);
        assert.equal(leaf.prev_active, a);
    });

    test('activating a window the leaf does not hold changes nothing', () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        leaf.activate(d.id);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 0);
    });

    test('removing a window that is not shown keeps the one that is', () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        assert.equal(leaf.remove(b.id), 1);
        assert.deepEqual(ids(leaf), [a.id, c.id]);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 1);
    });

    test('removing a window the leaf does not hold returns null', () => {
        const leaf = three();
        assert.equal(leaf.remove(d.id), null);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
    });

    test('removing the shown window returns to the one shown before', () => {
        const leaf = three();
        leaf.activate(c.id);
        leaf.remove(c.id);
        assert.equal(leaf.active, a);
        assert.equal(leaf.prev_active, null);
    });

    test('removing the shown window without one before shows the one now in its place', () => {
        const leaf = three();
        leaf.activate(b.id);
        leaf.remove(a.id);
        leaf.remove(b.id);
        assert.deepEqual(ids(leaf), [c.id]);
        assert.equal(leaf.active, c);
    });

    test('removing the last tab while it is shown shows the tab before it', () => {
        const leaf = new Leaf(c);
        leaf.insert(a, false);
        leaf.insert(b, true);
        leaf.activate(b.id);
        leaf.remove(c.id);
        leaf.remove(b.id);
        assert.deepEqual(ids(leaf), [a.id]);
        assert.equal(leaf.active, a);
    });

    test('removing the window shown before forgets it', () => {
        const leaf = three();
        leaf.activate(c.id);
        leaf.remove(a.id);
        assert.equal(leaf.prev_active, null);
    });

    test('replacing the shown window shows the new one in its place', () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        leaf.replace(a.id, d);
        assert.deepEqual(ids(leaf), [d.id, b.id, c.id]);
        assert.equal(leaf.active, d);
        assert.equal(tabs.count, 1);
    });

    test('replacing the window shown before remembers the new one instead', () => {
        const leaf = three();
        leaf.activate(b.id);
        leaf.replace(a.id, d);
        assert.equal(leaf.prev_active, d);
    });

    test('replacing a window with itself changes nothing', () => {
        const leaf = three();
        leaf.replace(b.id, b);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
        assert.equal(leaf.active, a);
    });

    test('replacing a window the leaf does not hold changes nothing', () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        leaf.replace(d.id, b);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
        assert.equal(tabs.count, 0);
    });

    test('moving a tab swaps it with its neighbour and keeps the shown window', () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        assert.equal(leaf.move_right(a.id), true);
        assert.deepEqual(ids(leaf), [b.id, a.id, c.id]);
        assert.equal(leaf.move_left(c.id), true);
        assert.deepEqual(ids(leaf), [b.id, c.id, a.id]);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 2);
    });

    test('moving a tab to a place shifts the tabs between, and keeps the shown window', () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        leaf.move_to(a.id, 2);
        assert.deepEqual(ids(leaf), [b.id, c.id, a.id]);
        leaf.move_to(a.id, 0);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
        assert.equal(leaf.active, a);
        assert.equal(tabs.count, 2);
    });

    test('moving a tab past either end keeps it in the leaf, at that end', () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        leaf.move_to(b.id, 9);
        assert.deepEqual(ids(leaf), [a.id, c.id, b.id]);
        leaf.move_to(b.id, -3);
        assert.deepEqual(ids(leaf), [b.id, a.id, c.id]);
        assert.equal(tabs.count, 2);
    });

    test("moving a tab to where it is, or a window that isn't in the leaf, changes nothing", () => {
        const leaf = three();
        const tabs = counting();
        leaf.create_tab_bar(() => tabs);
        leaf.move_to(b.id, 1);
        leaf.move_to(d.id, 0);
        assert.deepEqual(ids(leaf), [a.id, b.id, c.id]);
        assert.equal(tabs.count, 0);
    });

    test('moving a tab past either end takes it out of the leaf', () => {
        const leaf = three();
        assert.equal(leaf.move_left(a.id), false);
        assert.deepEqual(ids(leaf), [b.id, c.id]);
        assert.equal(leaf.move_right(c.id), false);
        assert.deepEqual(ids(leaf), [b.id]);
    });
});
