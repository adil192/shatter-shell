import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
    add,
    clamp,
    downward_distance,
    fmt,
    intersection,
    leftward_distance,
    move_edges,
    nearest_side,
    overlay_area,
    rightward_distance,
    shortest_side,
    Side,
    upward_distance,
} from '../src/core/geom.js';

/** A 100×100 square at (0, 0) */
const square = Mtk.Rectangle.new(0, 0, 100, 100);

const framed = (rect: Mtk.Rectangle) => ({ get_frame_rect: () => rect });

describe('intersection', () => {
    test('is where the two rectangles overlap', () => {
        const other = Mtk.Rectangle.new(50, 60, 100, 100);
        const expected = Mtk.Rectangle.new(50, 60, 50, 40);
        assert.deepEqual(intersection(square, other), expected);
        assert.deepEqual(intersection(other, square), expected);
    });

    test('a rectangle inside the other is the whole of it', () => {
        const inner = Mtk.Rectangle.new(10, 20, 30, 40);
        assert.deepEqual(intersection(square, inner), inner);
    });

    test('rectangles that only touch, or are apart, do not overlap', () => {
        assert.equal(intersection(square, Mtk.Rectangle.new(100, 0, 50, 50)), null);
        assert.equal(intersection(square, Mtk.Rectangle.new(0, 100, 50, 50)), null);
        assert.equal(intersection(square, Mtk.Rectangle.new(200, 200, 50, 50)), null);
    });
});

describe('clamp', () => {
    test('shrinks the rectangle to the part inside the bounds, in place', () => {
        const rect = Mtk.Rectangle.new(-20, 50, 60, 80);
        clamp(rect, square);
        assert.deepEqual(rect, Mtk.Rectangle.new(0, 50, 40, 50));
    });

    test('leaves the rectangle alone when it is outside the bounds', () => {
        const rect = Mtk.Rectangle.new(200, 200, 10, 10);
        clamp(rect, square);
        assert.deepEqual(rect, Mtk.Rectangle.new(200, 200, 10, 10));
    });
});

describe('add', () => {
    test('adds each field, in place', () => {
        const rect = Mtk.Rectangle.new(1, 2, 3, 4);
        add(rect, Mtk.Rectangle.new(10, -20, 30, -4));
        assert.deepEqual(rect, Mtk.Rectangle.new(11, -18, 33, 0));
    });
});

describe('move_edges', () => {
    test('moves an edge that stays inside the bounds', () => {
        const rect = Mtk.Rectangle.new(50, 0, 50, 100);
        const delta = Mtk.Rectangle.new(-10, 0, 10, 0);
        const bounds = Mtk.Rectangle.new(0, 0, 100, 100);
        move_edges(rect, delta, bounds);
        assert.deepEqual(rect, Mtk.Rectangle.new(40, 0, 60, 100));
    });

    test('keeps the right edge in place when the left edge is already at the bounds', () => {
        const rect = Mtk.Rectangle.new(0, 0, 50, 100);
        const delta1 = Mtk.Rectangle.new(0, 0, 10, 0);
        const delta2 = Mtk.Rectangle.new(-10, 0, 10, 0);
        const bounds = Mtk.Rectangle.new(0, 0, 100, 100);
        // this mirrors the actual calling order in the productive code
        move_edges(rect, delta1, bounds);
        move_edges(rect, delta2, bounds);
        assert.deepEqual(rect, Mtk.Rectangle.new(0, 0, 60, 100));
    });

    test('keeps the bottom edge in place when the top edge is already at the bounds', () => {
        const rect = Mtk.Rectangle.new(0, 0, 100, 50);
        const delta1 = Mtk.Rectangle.new(0, 0, 0, 10);
        const delta2 = Mtk.Rectangle.new(0, -10, 0, 10);
        const bounds = Mtk.Rectangle.new(0, 0, 100, 100);
        move_edges(rect, delta1, bounds);
        move_edges(rect, delta2, bounds);
        assert.deepEqual(rect, Mtk.Rectangle.new(0, 0, 100, 60));
    });
});

describe('fmt', () => {
    test('lists the fields in order', () => {
        assert.equal(fmt(Mtk.Rectangle.new(1, 2, 3, 4)), 'Rect(1,2,3,4)');
    });
});

describe('nearest_side', () => {
    test('picks the side whose middle is nearest', () => {
        assert.deepEqual(nearest_side([10, 50], square, false), { distance: 10, side: Side.LEFT });
        assert.deepEqual(nearest_side([90, 50], square, false), { distance: 10, side: Side.RIGHT });
        assert.deepEqual(nearest_side([50, 10], square, false), { distance: 10, side: Side.TOP });
        assert.deepEqual(nearest_side([50, 90], square, false), { distance: 10, side: Side.BOTTOM });
    });

    test('the center only counts when stacking with the mouse', () => {
        assert.equal(nearest_side([50, 45], square, false).side, Side.TOP);
        assert.deepEqual(nearest_side([50, 45], square, true), { distance: 5, side: Side.CENTER });
    });

    test('a tie between left and right goes to the right', () => {
        assert.equal(nearest_side([50, 50], square, false).side, Side.RIGHT);
    });

    test('measures from the middle of each side, not the nearest point on it', () => {
        // (10, 10) is 10 from the left and top edges, but their middles are 40.something away
        const { distance } = nearest_side([10, 10], square, false);
        assert.equal(distance, Math.sqrt(10 * 10 + 40 * 40));
    });
});

describe('overlay_area', () => {
    const area = Mtk.Rectangle.new(10, 20, 200, 100);

    test('a side takes the half of the area on that side', () => {
        assert.deepEqual(overlay_area(area, Side.LEFT), Mtk.Rectangle.new(10, 20, 100, 100));
        assert.deepEqual(overlay_area(area, Side.RIGHT), Mtk.Rectangle.new(110, 20, 100, 100));
        assert.deepEqual(overlay_area(area, Side.TOP), Mtk.Rectangle.new(10, 20, 200, 50));
        assert.deepEqual(overlay_area(area, Side.BOTTOM), Mtk.Rectangle.new(10, 70, 200, 50));
    });

    test('the center takes all of it', () => {
        assert.deepEqual(overlay_area(area, Side.CENTER), area);
    });

    test('returns a new rectangle', () => {
        assert.notEqual(overlay_area(area, Side.CENTER), area);
    });
});

describe('shortest_side', () => {
    test('is the distance to the nearest middle of a side', () => {
        assert.equal(shortest_side([10, 50], square), 10);
        assert.equal(shortest_side([50, 120], square), 20);
    });
});

describe('directional distances', () => {
    const above = framed(Mtk.Rectangle.new(0, 0, 100, 100));
    const below = framed(Mtk.Rectangle.new(0, 150, 100, 100));
    const left = framed(Mtk.Rectangle.new(0, 0, 100, 100));
    const right = framed(Mtk.Rectangle.new(130, 0, 100, 100));

    test('upward: from the bottom of the first to the top of the second', () => {
        assert.equal(upward_distance(above, below), 50);
    });

    test('downward: from the top of the first to the bottom of the second', () => {
        assert.equal(downward_distance(below, above), 50);
    });

    test('rightward: from the left of the first to the right of the second', () => {
        assert.equal(rightward_distance(right, left), 30);
    });

    test('leftward: from the right of the first to the left of the second', () => {
        assert.equal(leftward_distance(left, right), 30);
    });
});
