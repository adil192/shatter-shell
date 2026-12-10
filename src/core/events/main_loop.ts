/** The main loop that the extension's queued work runs on */
export interface MainLoop {
    /** Runs `tick` when the loop is idle, again for as long as it returns true. Returns its source id. */
    idle(tick: () => boolean): number;

    /** Stops a source that `idle` started */
    remove(source: number): void;
}
