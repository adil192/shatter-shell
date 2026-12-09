import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { NodeLeaf } from '../src/core/tree/node.js';
import { Placements } from '../src/core/tree/placements.js';
import { AUTO, FakeTabBar, at, forest_with_one, source } from './fake_tree.js';

describe('Placements', () => {
    test('keep where windows go, and which tab bars need placing', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        const layout = new Placements(source());

        top.measure(layout, top.area);

        assert.deepEqual(layout.windows.get(1), at(0, 0, 500, 500));
        assert.deepEqual(layout.leaves, []);
    });

    test('measuring again keeps each window in its first turn at its latest place, and queues tab bars each time', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        const right = top.right;
        assert.ok(right instanceof NodeLeaf);
        right.give_tabs(() => new FakeTabBar());
        const layout = new Placements(source());

        top.measure(layout, top.area);
        top.set_ratio(600).measure(layout, top.area);

        assert.deepEqual([...layout.windows.keys()], [1, 2]);
        assert.deepEqual(layout.windows.get(1), at(0, 0, 608, 500));
        assert.deepEqual(layout.windows.get(2), at(608, 0, 392, 500));
        assert.deepEqual(layout.leaves, [right, right]);
    });
});
