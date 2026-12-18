import GLib from 'gi://GLib';

import type { SignalID } from '../../core/common/ids.js';

/**
 * An executor that polls iterable periodically.
 * Quits polling when the iterable is exhausted.
 */
export class OnceExecutor<X, T extends Iterable<X, void> = X[]> {
    #iterable: T;
    #source: SignalID | null = null;

    constructor(iterable: T) {
        this.#iterable = iterable;
    }

    start(delay: number, apply: (v: X) => boolean, then?: () => void) {
        this.stop();

        const iterator = this.#iterable[Symbol.iterator]();

        this.#source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            const next = iterator.next().value ?? undefined;
            if (typeof next === 'undefined') {
                if (then) then();
                return GLib.SOURCE_REMOVE;
            } else {
                return apply(next);
            }
        });
    }

    stop() {
        if (this.#source !== null) {
            GLib.source_remove(this.#source);
            this.#source = null;
        }
    }
}

/**
 * An executor that polls #channel periodically.
 * Continues polling even if #channel is empty.
 */
export class ChannelExecutor<X> {
    #channel: Array<X> = [];

    #source: number | null = null;

    clear() {
        this.#channel.splice(0);
    }

    get length(): number {
        return this.#channel.length;
    }

    send(v: X) {
        this.#channel.push(v);
    }

    start(delay: number, apply: (v: X) => boolean) {
        this.stop();

        this.#source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            const next = this.#channel.shift();
            if (typeof next === 'undefined') {
                return GLib.SOURCE_CONTINUE;
            } else {
                return apply(next);
            }
        });
    }

    stop() {
        if (this.#source !== null) {
            GLib.source_remove(this.#source);
            this.#source = null;
        }
    }
}
