import Mtk from 'gi://Mtk';

import type { ShatterWindow } from '../shatter_window.js';
import type { Fork } from './fork.js';
import type { TabBar } from './tab_bar.js';

import { NodeKind } from './node.js';

/** A window, or windows shown one at a time under a tab bar */
export class Leaf {
    readonly kind: NodeKind.LEAF = NodeKind.LEAF;
    idx: number | null = null;
    rect: Mtk.Rectangle | null = null;
    parent: Fork | null = null;

    private readonly _windows: Array<ShatterWindow>;
    private _active: ShatterWindow;
    private _prev_active: ShatterWindow | null = null;
    private _tab_bar: TabBar | null = null;

    constructor(window: ShatterWindow) {
        this._windows = [window];
        this._active = window;
    }

    get windows(): ReadonlyArray<ShatterWindow> {
        return this._windows;
    }

    get active(): ShatterWindow {
        return this._active;
    }

    get prev_active(): ShatterWindow | null {
        return this._prev_active;
    }

    /** The tab bar, which the leaf has exactly while it has tabs */
    get tab_bar(): TabBar | null {
        return this._tab_bar;
    }

    get tabbed(): boolean {
        return this._tab_bar !== null;
    }

    /** Gives the leaf tabs, and a bar made for it, unless it has them */
    create_tab_bar(make: (leaf: Leaf) => TabBar) {
        if (!this._tab_bar) this._tab_bar = make(this);
    }

    /** Takes the leaf's tabs, and destroys its bar */
    destroy_tab_bar() {
        this._tab_bar?.destroy();
        this._tab_bar = null;
    }

    find(window_id: WindowID): number | null {
        const idx = this._windows.findIndex(other => window_id === other.id);
        return idx === -1 ? null : idx;
    }

    activate(window_id: WindowID) {
        const idx = this.find(window_id);
        const window = idx === null ? undefined : this._windows[idx];
        if (!window) return;

        if (this._active !== window) {
            this._prev_active = this._active;
            this._active = window;
        }

        this._tab_bar?.redraw();
    }

    insert(window: ShatterWindow, at_end: boolean) {
        if (at_end) {
            this._windows.push(window);
        } else {
            this._windows.unshift(window);
        }
        this.parent?.hold_window(this, window);

        this._tab_bar?.redraw();
    }

    remove(window_id: WindowID): number | null {
        const idx = this.find(window_id);
        if (idx === null) return null;

        const [window] = this._windows.splice(idx, 1);
        if (!window) return null;
        this.parent?.let_go_window(this, window);

        if (this._prev_active === window) this._prev_active = null;

        if (this._active === window) {
            const next = this._prev_active ?? this._windows[Math.min(idx, this._windows.length - 1)];
            if (next) this._active = next;
            this._prev_active = null;
        }

        this._tab_bar?.redraw();
        return idx;
    }

    replace(old: WindowID, window: ShatterWindow) {
        const idx = this.find(old);
        const previous = idx === null ? undefined : this._windows[idx];
        if (idx === null || !previous) return;

        this._windows[idx] = window;
        this.parent?.hold_window(this, window);
        // A window that replaced itself stays linked
        if (this.find(old) === null) this.parent?.let_go_window(this, previous);
        if (this._active === previous) this._active = window;
        if (this._prev_active === previous) this._prev_active = window;

        this._tab_bar?.redraw();
    }

    /** Moves a window left in the stack, or out of it at the left end */
    move_left(window_id: WindowID): boolean {
        const idx = this.find(window_id);
        if (idx === null) return false;

        if (idx === 0) {
            this.remove(window_id);
            return false;
        }

        this.swap(idx - 1, idx);
        return true;
    }

    /** Moves a window right in the stack, or out of it at the right end */
    move_right(window_id: WindowID): boolean {
        const idx = this.find(window_id);
        if (idx === null) return false;

        if (idx === this._windows.length - 1) {
            this.remove(window_id);
            return false;
        }

        this.swap(idx + 1, idx);
        return true;
    }

    private swap(from: number, to: number) {
        const a = this._windows[from];
        const b = this._windows[to];
        if (a === undefined || b === undefined) return;

        this._windows[from] = b;
        this._windows[to] = a;
        this._tab_bar?.redraw();
    }
}
