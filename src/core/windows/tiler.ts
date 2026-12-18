import type { WindowID } from '../common/ids.js';

/** Puts windows into their tree and takes them out, for what core decides */
export interface Tiler {
    /** Tiles the window where a newly opened one would go */
    tile(window: WindowID): void;

    /** Takes the window out of its tree, if it is in one */
    untile(window: WindowID): void;
}
