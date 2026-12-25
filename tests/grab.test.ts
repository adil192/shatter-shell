import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Leaf } from '../src/core/leaf.js';
import type { ShatterWindow } from '../src/core/shatter_window.js';

import { DropAction, Grab, GrabKind, type Target } from '../src/core/grab.js';
import { windowID } from '../src/core/ids.js';
import { Movement } from '../src/core/movement.js';

class FakeWindow implements ShatterWindow {
    readonly id = windowID(0);
    leaf: Leaf | null = null;
    constructor(public rect: Mtk.Rectangle) {}
    minimum_size(): [number, number] {
        return [0, 0];
    }
    frame(): Mtk.Rectangle {
        return this.rect.copy();
    }
    move() {}
    change_workspace() {}
    has_focus() {
        return false;
    }
}

const at = (x: number, y: number, width = 100, height = 100) => Mtk.Rectangle.new(x, y, width, height);

function grabbed(kind = GrabKind.MouseMove) {
    const window = new FakeWindow(at(0, 0));
    const grab = new Grab();
    grab.start(window, kind, false);
    return { window, grab };
}

describe('Grab', () => {
    describe('start', () => {
        test('previews only a move with the mouse, outside the overview', () => {
            const window = new FakeWindow(at(0, 0));
            assert.equal(new Grab().start(window, GrabKind.MouseMove, false), true);
            assert.equal(new Grab().start(window, GrabKind.MouseMove, true), false);
            assert.equal(new Grab().start(window, GrabKind.KeyboardMove, false), false);
            assert.equal(new Grab().start(window, GrabKind.Resize, false), false);
        });

        test('remembers the grabbed window until it is cancelled', () => {
            const { window, grab } = grabbed();
            assert.equal(grab.window, window);
            grab.cancel();
            assert.equal(grab.window, null);
        });
    });

    describe('dropped', () => {
        test('a move that left the window where it was does nothing', () => {
            const { window, grab } = grabbed();
            assert.equal(grab.dropped(window, [50, 50], true), DropAction.None);
            assert.equal(grab.dropped(window, [50, 50], false), DropAction.None);
        });

        test('a window dropped away from where it was is placed there', () => {
            const { window, grab } = grabbed();
            window.rect = at(300, 0);
            assert.equal(grab.dropped(window, [350, 50], true), DropAction.Place);
            assert.equal(grab.dropped(window, [350, 50], false), DropAction.Place);
        });

        test('dropped within where it was, a window that is not in a tree is reflowed', () => {
            const { window, grab } = grabbed();
            window.rect = at(10, 0);
            assert.equal(grab.dropped(window, [50, 50], false), DropAction.Reflow);
            assert.equal(grab.dropped(window, [50, 50], true), DropAction.Place);
        });

        test('a keyboard move counts as a move', () => {
            const { window, grab } = grabbed(GrabKind.KeyboardMove);
            window.rect = at(300, 0);
            assert.equal(grab.dropped(window, [350, 50], true), DropAction.Place);
        });

        test('nothing happens without a grab', () => {
            const window = new FakeWindow(at(300, 0));
            assert.equal(new Grab().dropped(window, [350, 50], true), DropAction.None);
        });
    });

    describe('resized', () => {
        test('says how the frame changed since the grab started', () => {
            const { window, grab } = grabbed(GrabKind.Resize);
            window.rect = at(0, 0, 150);
            assert.equal(grab.resized(window), Movement.GROW | Movement.RIGHT);
        });

        test('a resize that changed nothing, or no grab, is no movement', () => {
            const { window, grab } = grabbed(GrabKind.Resize);
            assert.equal(grab.resized(window), Movement.NONE);
            assert.equal(new Grab().resized(window), Movement.NONE);
        });
    });

    describe('overlay_for', () => {
        const grab = new Grab();
        const target = (changes: Partial<Target> = {}): Target => ({
            frame: at(100, 0),
            sibling: false,
            fork_area: at(0, 0, 200),
            dragged_from_stack: false,
            ...changes,
        });

        test('an empty workspace takes all of its area', () => {
            assert.deepEqual(grab.overlay_for([10, 10], at(0, 0, 500), target(), false), at(0, 0, 500));
        });

        test('nothing to preview without a target', () => {
            assert.equal(grab.overlay_for([10, 10], null, null, false), null);
        });

        test('beside another window, the half of its frame nearest the pointer', () => {
            assert.deepEqual(grab.overlay_for([105, 50], null, target(), false), at(100, 0, 50));
        });

        test("beside a sibling it isn't stacked with, the half of their fork nearest the pointer", () => {
            assert.deepEqual(grab.overlay_for([190, 50], null, target({ sibling: true }), false), at(100, 0, 100));
        });

        test('from a stack, a sibling counts as any other window', () => {
            assert.deepEqual(
                grab.overlay_for([105, 50], null, target({ sibling: true, dragged_from_stack: true }), false),
                at(100, 0, 50),
            );
        });
    });
});
