import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { TilingRules, WindowKind } from '../src/core/windows/shatter_window.js';
import type { Tiler } from '../src/core/windows/tiler.js';

import { FakeWindow } from './fake_tree.js';

function rules(oversized: [number, number] = [0, 0], floats: Array<[string, string]> = []) {
    const asked: Array<[string, string]> = [];
    const r: TilingRules = {
        oversized: () => oversized,
        shall_float: (wm_class, title) => {
            asked.push([wm_class, title]);
            return floats.some(([c, t]) => c === wm_class && t === title);
        },
    };
    return { r, asked };
}

const window = (facts: Partial<WindowKind> = {}) => new FakeWindow(1, undefined, undefined, facts);

function tiler() {
    const calls: string[] = [];
    const t: Tiler = {
        tile: id => calls.push(`tile ${id}`),
        untile: id => calls.push(`untile ${id}`),
    };
    return { t, calls };
}

describe('toggle_floating', () => {
    test('a window that may tile floats, and is untiled', () => {
        const w = window();
        w.force_tile = true;
        const { t, calls } = tiler();
        w.toggle_floating(true, t);
        assert.deepEqual(calls, ['untile 1']);
        assert.equal(w.floating, true);
        assert.equal(w.force_tile, false);
        assert.equal(w.tilable(rules().r), false);
    });

    test('a window that may not tile is made to tile, and is tiled', () => {
        const w = window({ transient: true });
        w.floating = true;
        const { t, calls } = tiler();
        w.toggle_floating(false, t);
        assert.deepEqual(calls, ['tile 1']);
        assert.equal(w.floating, false);
        assert.equal(w.force_tile, true);
        assert.equal(w.tilable(rules().r), true);
    });
});

describe('tilable', () => {
    test('a normal, resizable window with a class tiles', () => {
        assert.equal(window().tilable(rules().r), true);
    });

    test("the user's choice wins", () => {
        const forced = window({ normal: false, transient: true, wm_class: null });
        forced.force_tile = true;
        assert.equal(forced.tilable(rules().r), true);

        const floated = window();
        floated.floating = true;
        assert.equal(floated.tilable(rules().r), false);

        // Forcing it to tile wins over floating it
        floated.force_tile = true;
        assert.equal(floated.tilable(rules().r), true);
    });

    test('a drop-down terminal, a dialog, a panel or a window off the taskbar floats', () => {
        assert.equal(window({ role: 'quake' }).tilable(rules().r), false);
        assert.equal(window({ transient: true }).tilable(rules().r), false);
        assert.equal(window({ normal: false }).tilable(rules().r), false);
        assert.equal(window({ skips_taskbar: true }).tilable(rules().r), false);
    });

    test("a window that can't be resized floats", () => {
        assert.equal(window({ min: [300, 200], max: [300, 200] }).tilable(rules().r), false);
        assert.equal(window({ min: [300, 200], max: [400, 200] }).tilable(rules().r), false);
        assert.equal(window({ min: [300, 200], max: [400, 300] }).tilable(rules().r), true);
        // Only a known maximum counts
        assert.equal(window({ min: [300, 200], max: null }).tilable(rules().r), true);
    });

    test('a window whose minimum size is over the oversized limit floats; 0 is no limit', () => {
        const big = window({ min: [1500, 900] });
        assert.equal(big.tilable(rules([1400, 0]).r), false);
        assert.equal(big.tilable(rules([0, 800]).r), false);
        assert.equal(big.tilable(rules([1600, 1000]).r), true);
        assert.equal(big.tilable(rules([0, 0]).r), true);
        // Without a known minimum it isn't oversized
        assert.equal(window().tilable(rules([1, 1]).r), true);
    });

    test('a window without a class floats; a blank class is the app name', () => {
        assert.equal(window({ wm_class: null }).tilable(rules().r), false);

        const { r, asked } = rules();
        assert.equal(window({ wm_class: '  ', name: 'Files', title: 'Home' }).tilable(r), true);
        assert.deepEqual(asked, [['Files', 'Home']]);
    });

    test('the floating exceptions are asked by class and title', () => {
        const { r, asked } = rules([0, 0], [['firefox', 'Library']]);
        assert.equal(window({ wm_class: 'firefox', title: 'Library' }).tilable(r), false);
        assert.equal(window({ wm_class: 'firefox', title: 'Mozilla' }).tilable(r), true);
        assert.deepEqual(asked, [
            ['firefox', 'Library'],
            ['firefox', 'Mozilla'],
        ]);
    });
});
