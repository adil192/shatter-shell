import Mtk from 'gi://Mtk';

import type { Fork } from './fork.js';
import type { ShatterWindow } from './shatter_window.js';
import type { TabBar } from './tab_bar.js';

import { type MtkRectangleJson, rectFromJson, rectToJson } from './geom.js';
import { NodeKind } from './node.js';

export type LeafJson = {
    kind: NodeKind.LEAF;
    tab_bar_idx: number | null;
    ids: Array<WindowID>;
    active: WindowID;
    rect?: MtkRectangleJson;
};

/** A window, or windows shown one at a time under a tab bar */
export class Leaf {
    readonly kind: NodeKind.LEAF = NodeKind.LEAF;
    tab_bar_idx: number | null = null;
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

    toJson(): LeafJson {
        return {
            kind: NodeKind.LEAF,
            tab_bar_idx: this.tab_bar_idx,
            ids: this._windows.map(window => window.id),
            active: this._active.id,
            rect: this.rect ? rectToJson(this.rect) : undefined,
        };
    }

    /** Without its tab bar; null once none of its windows are open any more */
    static fromJson(json: LeafJson, window_of: (id: WindowID) => ShatterWindow | null): Leaf | null {
        const windows = json.ids.map(window_of).filter(window => window !== null);
        const active = window_of(json.active) ?? windows[0];
        if (!active) return null;

        // Built around its active window, so it has no tab that was active before it
        const leaf = new Leaf(active);
        const at = windows.indexOf(active);
        for (const window of windows.slice(0, at).toReversed()) leaf.insert(window, false);
        for (const window of windows.slice(at + 1)) leaf.insert(window, true);
        leaf.tab_bar_idx = json.tab_bar_idx;
        leaf.rect = json.rect ? rectFromJson(json.rect) : null;
        return leaf;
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

    get tab_bar(): TabBar | null {
        return this._tab_bar;
    }

    /** Whether the leaf has a tab bar. */
    get tabbed(): boolean {
        return this._tab_bar !== null;
    }

    /** Gives the leaf a tab bar unless it already has one. */
    create_tab_bar(make: (leaf: Leaf) => TabBar) {
        if (!this._tab_bar) this._tab_bar = make(this);
    }

    /** Removes and destroys the tab bar. */
    destroy_tab_bar() {
        this._tab_bar?.destroy();
        this._tab_bar = null;
    }

    find(window: ShatterWindow): number | null {
        const idx = this._windows.indexOf(window);
        return idx === -1 ? null : idx;
    }

    activate(window: ShatterWindow) {
        if (this.find(window) === null) return;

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

    remove(window: ShatterWindow): number | null {
        const idx = this.find(window);
        if (idx === null) return null;

        this._windows.splice(idx, 1);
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

    replace(old: ShatterWindow, window: ShatterWindow) {
        const idx = this.find(old);
        if (idx === null) return;

        this._windows[idx] = window;
        this.parent?.hold_window(this, window);
        // A window that replaced itself stays linked
        if (this.find(old) === null) this.parent?.let_go_window(this, old);
        if (this._active === old) this._active = window;
        if (this._prev_active === old) this._prev_active = window;

        this._tab_bar?.redraw();
    }

    /** Moves a window left in the stack, or out of it at the left end */
    move_left(window: ShatterWindow): boolean {
        const idx = this.find(window);
        if (idx === null) return false;

        if (idx === 0) {
            this.remove(window);
            return false;
        }

        this.swap(idx - 1, idx);
        return true;
    }

    /** Moves a window right in the stack, or out of it at the right end */
    move_right(window: ShatterWindow): boolean {
        const idx = this.find(window);
        if (idx === null) return false;

        if (idx === this._windows.length - 1) {
            this.remove(window);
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
