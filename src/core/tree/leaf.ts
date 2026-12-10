import Mtk from 'gi://Mtk';

import type { WindowID } from '../common/ids.js';
import type { ShatterWindow } from '../windows/shatter_window.js';
import type { Layout } from './layout.js';
import type { TabBar } from './tab_bar.js';

import { type MtkRectangleJson, rectFromJson, rectToJson } from '../geom.js';
import { Node } from './node.js';

/** A window, or windows shown one at a time under a tab bar */
export class Leaf extends Node {
    rect: Mtk.Rectangle | null = null;

    private readonly _windows: Array<ShatterWindow>;
    private _active: ShatterWindow;
    private _prev_active: ShatterWindow | null = null;
    private _tab_bar: TabBar | null = null;

    constructor(window: ShatterWindow) {
        super();
        this._windows = [window];
        this._active = window;
    }

    toJson(): LeafJson {
        return {
            kind: 'leaf',
            tabbed: this.tabbed,
            ids: this._windows.map(window => window.id),
            active: this._active.id,
            rect: this.rect ? rectToJson(this.rect) : undefined,
        };
    }

    /** Without its tabs; null once none of its windows are open any more */
    static fromJson(json: LeafJson, window_of: (id: WindowID) => ShatterWindow | null): Leaf | null {
        const windows = json.ids.map(window_of).filter(window => window !== null);
        const active = window_of(json.active) ?? windows[0];
        if (!active) return null;

        // Built around its active window, so it has no tab that was active before it
        const leaf = new Leaf(active);
        const at = windows.indexOf(active);
        for (const window of windows.slice(0, at).toReversed()) leaf.insert(window, false);
        for (const window of windows.slice(at + 1)) leaf.insert(window, true);
        leaf.rect = json.rect ? rectFromJson(json.rect) : null;
        return leaf;
    }

    override is_leaf(): this is Leaf {
        return true;
    }

    override has(window_id: WindowID): this is Leaf {
        return this._windows.some(other => window_id === other.id);
    }

    windows_below(): Iterable<ShatterWindow> {
        return this._windows;
    }

    /** The largest minimum size of its windows, plus the tab bar's height when it has tabs */
    minimum_size(layout: Layout): [number, number] {
        if (!this.tabbed) return this._active.minimum_size();

        let width = 0;
        let height = 0;
        for (const window of this._windows) {
            const [window_width, window_height] = window.minimum_size();
            width = Math.max(width, window_width);
            height = Math.max(height, window_height);
        }
        return [width, height + layout.tab_height()];
    }

    lay_out(layout: Layout, area: Mtk.Rectangle) {
        this.rect = area.copy();
        if (this.tabbed) {
            const tab_height = layout.tab_height();
            this.rect.y = Math.trunc(this.rect.y + tab_height);
            this.rect.height = Math.trunc(this.rect.height - tab_height);
        }

        for (const window of this._windows) {
            window.move(this.tabbed ? this.rect : this.rect.copy());
        }

        this._tab_bar?.redraw();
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

    /**
     * Toggles the leaf's tabs: a lone window gets them if `toggled`, and a stack of only one window loses them.
     * Returns whether they changed.
     */
    unstack(toggled: boolean, make: (leaf: Leaf) => TabBar): boolean {
        if (!this.tabbed) {
            if (!toggled) return false;
            this.create_tab_bar(make);
        } else if (this._windows.length === 1) {
            this.destroy_tab_bar();
        } else {
            return false;
        }
        return true;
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

    /** Moves a window's tab to `index`, clamped to the tabs there are, and keeps it in the leaf */
    move_to(window_id: WindowID, index: number) {
        const from = this.find(window_id);
        if (from === null) return;

        const to = Math.max(0, Math.min(this._windows.length - 1, index));
        if (to === from) return;

        const [window] = this._windows.splice(from, 1);
        this._windows.splice(to, 0, window!);
        this._tab_bar?.redraw();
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

export type LeafJson = {
    kind: 'leaf';
    tabbed: boolean;
    ids: Array<WindowID>;
    active: WindowID;
    rect?: MtkRectangleJson;
};
