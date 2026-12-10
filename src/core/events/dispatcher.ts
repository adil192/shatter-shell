import type { ShatterEvent } from './events.js';
import type { MainLoop } from './main_loop.js';

/**
 * Queues events and hands them to `run` on the main loop, the oldest first, one per idle tick, so
 * that the loop gets to other work in between. The idle source exists only while events are queued.
 */
export class Dispatcher {
    private readonly queue: Array<ShatterEvent> = [];
    private source: number | null = null;

    constructor(
        private readonly main_loop: MainLoop,
        private readonly run: (event: ShatterEvent) => void,
    ) {}

    push(event: ShatterEvent) {
        this.queue.push(event);
        if (this.source !== null) return;

        this.source = this.main_loop.idle(() => {
            const next = this.queue.shift();
            if (next !== undefined) this.run(next);

            if (this.queue.length === 0) {
                this.source = null;
                return false;
            }

            return true;
        });
    }

    /** Drops the queued events, and stops the idle source */
    clear() {
        this.queue.splice(0);

        if (this.source !== null) {
            this.main_loop.remove(this.source);
            this.source = null;
        }
    }
}
