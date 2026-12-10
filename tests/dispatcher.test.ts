import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { MainLoop } from '../src/core/events/main_loop.js';

import { Dispatcher } from '../src/core/events/dispatcher.js';

/** A main loop that runs its idle sources only when told to */
class FakeLoop implements MainLoop {
    sources = new Map<number, () => boolean>();
    next = 1;
    idle(tick: () => boolean): number {
        const id = this.next++;
        this.sources.set(id, tick);
        return id;
    }
    remove(source: number) {
        this.sources.delete(source);
    }
    /** Runs one tick of every source */
    tick() {
        for (const [id, tick] of this.sources) if (!tick()) this.sources.delete(id);
    }
}

function made() {
    const loop = new FakeLoop();
    const ran: Array<string> = [];
    const dispatcher = new Dispatcher<string>(loop, event => ran.push(event));
    return { loop, ran, dispatcher };
}

describe('Dispatcher', () => {
    test('runs nothing until the loop is idle', () => {
        const { dispatcher, ran, loop } = made();
        dispatcher.push('a');
        assert.deepEqual(ran, []);
        assert.equal(loop.sources.size, 1);
    });

    test('runs the oldest event first, one per tick, then stops its source', () => {
        const { dispatcher, ran, loop } = made();
        dispatcher.push('a');
        dispatcher.push('b');
        dispatcher.push('c');
        assert.equal(loop.sources.size, 1);

        loop.tick();
        assert.deepEqual(ran, ['a']);
        loop.tick();
        loop.tick();
        assert.deepEqual(ran, ['a', 'b', 'c']);
        assert.equal(loop.sources.size, 0);
    });

    test('an event pushed while running is run after those already queued', () => {
        const loop = new FakeLoop();
        const ran: Array<string> = [];
        const dispatcher: Dispatcher<string> = new Dispatcher<string>(loop, event => {
            ran.push(event);
            if (event === 'a') dispatcher.push('later');
        });
        dispatcher.push('a');
        dispatcher.push('b');
        loop.tick();
        loop.tick();
        loop.tick();
        assert.deepEqual(ran, ['a', 'b', 'later']);
        assert.equal(loop.sources.size, 0);
    });

    test('starts a new source once the queue was drained', () => {
        const { dispatcher, ran, loop } = made();
        dispatcher.push('a');
        loop.tick();
        dispatcher.push('b');
        assert.equal(loop.sources.size, 1);
        loop.tick();
        assert.deepEqual(ran, ['a', 'b']);
    });

    test('clear drops the queue and stops the source', () => {
        const { dispatcher, ran, loop } = made();
        dispatcher.push('a');
        dispatcher.push('b');
        dispatcher.clear();
        assert.equal(loop.sources.size, 0);
        loop.tick();
        assert.deepEqual(ran, []);

        dispatcher.push('c');
        loop.tick();
        assert.deepEqual(ran, ['c']);
    });
});
