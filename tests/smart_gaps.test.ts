import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { LayoutSizes } from '../src/core/layout_sizes.js';
import { NodeKind } from '../src/core/tree/node.js';
import * as gaps from '../src/core/tree/smart_gaps.js';
import { AUTO, at, forest_with_one } from './fake_tree.js';

const WORK_AREA = at(0, 0, 1000, 500);
const OUTER_AREA = at(8, 8, 984, 484);

function sizes() {
    const made = new LayoutSizes(1);
    made.set_gap_outer(2);
    return made;
}

describe('smart gaps', () => {
    test('a root fills its work area when on, and keeps its outer gaps when off', () => {
        assert.deepEqual(gaps.area(true, sizes(), WORK_AREA), WORK_AREA);
        assert.deepEqual(gaps.area(false, sizes(), WORK_AREA), OUTER_AREA);
    });

    test('refitting gaps a root of one branch, and keeps the gaps of a root of two', () => {
        const lone = forest_with_one().top;
        gaps.refit(lone, true, sizes(), WORK_AREA);
        assert.equal(lone.smart_gapped, true);
        assert.deepEqual(lone.area, WORK_AREA);

        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        top.smart_gapped = true;
        gaps.refit(top, true, sizes(), WORK_AREA);
        assert.equal(top.smart_gapped, false);
        assert.deepEqual(top.area, OUTER_AREA);
        assert.equal(top.length_left, 492);
    });

    test('refitting with smart gaps off gives a lone root its outer gaps', () => {
        const { top } = forest_with_one();
        top.smart_gapped = true;
        gaps.refit(top, false, sizes(), WORK_AREA);
        assert.equal(top.smart_gapped, false);
        assert.deepEqual(top.area, OUTER_AREA);
    });

    test('a second window joining a gapped root brings its outer gaps back', () => {
        const { forest, tabs, top, win } = forest_with_one();
        top.smart_gapped = true;
        gaps.after_join(top, sizes(), WORK_AREA);
        assert.equal(top.smart_gapped, true);

        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        gaps.after_join(top, sizes(), WORK_AREA);
        assert.equal(top.smart_gapped, false);
        assert.deepEqual(top.area, OUTER_AREA);
    });

    test('a gapped root gets its outer gaps back before a branch is split, even with one branch', () => {
        const { top } = forest_with_one();
        top.smart_gapped = true;
        gaps.before_split(top, sizes(), WORK_AREA);
        assert.equal(top.smart_gapped, false);
        assert.deepEqual(top.area, OUTER_AREA);
    });

    test('a root left with one branch fills its work area, only when smart gaps are on', () => {
        const off = forest_with_one().top;
        gaps.after_leave(off, false, WORK_AREA);
        assert.equal(off.smart_gapped, false);

        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        gaps.after_leave(top, true, WORK_AREA);
        assert.equal(top.smart_gapped, false);

        forest.detach(tabs, top, 2);
        gaps.after_leave(top, true, WORK_AREA);
        assert.equal(top.smart_gapped, true);
        assert.deepEqual(top.area, WORK_AREA);
    });

    test('only a root changes its gaps', () => {
        const { forest, tabs, top, win } = forest_with_one();
        forest.attach_window(tabs, win(1), win(2), AUTO, false);
        forest.attach_window(tabs, win(1), win(3), AUTO, false);
        const inner = top.left.inner;
        assert.ok(inner.kind === NodeKind.FORK);
        const fork = inner.fork;
        fork.smart_gapped = true;
        gaps.before_split(fork, sizes(), WORK_AREA);
        assert.equal(fork.smart_gapped, true);
    });
});
