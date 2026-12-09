import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { monitorID, workspaceID } from '../src/core/ids.js';
import { Movement } from '../src/core/movement.js';
import { Orientation } from '../src/core/tree/orientation.js';
import { Placements } from '../src/core/tree/placements.js';
import { resize } from '../src/core/tree/resize.js';
import { AUTO, at, fork_of, forest_of, forest_with_one, source } from './fake_tree.js';

describe('resize', () => {
    test('resizing a window grows its side of the fork', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        const layout = new Placements(source());

        resize(layout, top, 1, Movement.GROW | Movement.RIGHT, at(0, 0, 600, 500));

        assert.equal(top.length_left, 600);
        assert.equal(layout.windows.get(1)?.width, 608);
    });

    function two(tall = false) {
        const made = forest_of();
        const area = tall ? at(0, 0, 500, 1000) : at(0, 0, 1000, 500);
        const top = made.forest.add_tree(made.w.get(1)!, area, [monitorID(0), workspaceID(0)], true).root;
        made.forest.attach_window(made.tabs, made.w.get(1)!, made.w.get(2)!, AUTO, false);
        return { ...made, top, layout: new Placements(source()) };
    }

    test('the right window grown to the left moves the split to its left edge', () => {
        const { top, layout } = two();
        resize(layout, top, 2, Movement.GROW | Movement.LEFT, at(300, 0, 700, 500));
        assert.equal(top.length_left, 300);
    });

    test('the left window shrunk from the right moves the split to its right edge', () => {
        const { top, layout } = two();
        resize(layout, top, 1, Movement.SHRINK | Movement.LEFT, at(0, 0, 300, 500));
        assert.equal(top.length_left, 300);
    });

    test('the right window shrunk from the left moves the split to its left edge', () => {
        const { top, layout } = two();
        resize(layout, top, 2, Movement.SHRINK | Movement.RIGHT, at(700, 0, 300, 500));
        assert.equal(top.length_left, 700);
    });

    test('the upper window grown down moves the split of a vertical fork', () => {
        const { top, layout } = two(true);
        assert.equal(top.orientation, Orientation.VERTICAL);
        resize(layout, top, 1, Movement.GROW | Movement.DOWN, at(0, 0, 500, 700));
        assert.equal(top.length_left, 700);
        assert.equal(layout.windows.get(2)?.y, 704);
    });

    test('the lower window grown up moves the split to its top edge', () => {
        const { top, layout } = two(true);
        resize(layout, top, 2, Movement.GROW | Movement.UP, at(0, 300, 500, 700));
        assert.equal(top.length_left, 300);
    });

    test('the upper window shrunk from below moves the split to its bottom edge', () => {
        const { top, layout } = two(true);
        resize(layout, top, 1, Movement.SHRINK | Movement.UP, at(0, 0, 500, 300));
        assert.equal(top.length_left, 300);
    });

    test('the lower window shrunk from above moves the split to its top edge', () => {
        const { top, layout } = two(true);
        resize(layout, top, 2, Movement.SHRINK | Movement.DOWN, at(0, 700, 500, 300));
        assert.equal(top.length_left, 700);
    });

    test('an edge away from the split leaves the only fork of a tree as it was', () => {
        const { top, layout } = two();
        resize(layout, top, 1, Movement.GROW | Movement.LEFT, at(0, 0, 500, 500));
        assert.equal(top.length_left, 500);
        resize(layout, top, 2, Movement.GROW | Movement.RIGHT, at(500, 0, 500, 500));
        assert.equal(top.length_left, 500);
    });

    test('a window grown across the only fork of its tree changes no split', () => {
        const { top, layout } = two();
        resize(layout, top, 1, Movement.GROW | Movement.DOWN, at(0, 0, 500, 600));
        assert.equal(top.length_left, 500);
        assert.deepEqual(layout.windows.get(1), at(0, 0, 500, 500));
    });

    test('a window grown across its fork moves the split of the fork above', () => {
        const { forest, tabs, top, w, layout } = two();
        const down = { orientation: Orientation.VERTICAL, swap: false };
        forest.attach_window(tabs, w.get(2)!, w.get(3)!, down, false);
        const inner = fork_of(w.get(3)!)!;
        assert.equal(inner.parent, top);

        resize(layout, inner, 3, Movement.GROW | Movement.LEFT, at(300, 250, 700, 250));

        assert.equal(top.length_left, 300);
        assert.equal(inner.length_left, 250);
        assert.deepEqual(layout.windows.get(3), at(288, 250, 712, 250));
    });
});
