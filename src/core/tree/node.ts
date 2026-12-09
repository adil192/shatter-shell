import Mtk from 'gi://Mtk';

import type { ShatterWindow } from '../shatter_window.js';
import type { Fork, ForkJson } from './fork.js';

import { type MtkRectangleJson, rectFromJson, rectToJson } from '../geom.js';

/** A node of a tree: a fork, which splits its area between two nodes, or a leaf, which holds windows */
export type Node = Fork | NodeLeaf;

export interface TabBars {
    update_stack(stack: NodeLeaf): void;
}

/** The tab bar of a leaf with tabs */
export interface TabBar {
    /** Draws the bar again, after its leaf changed */
    update(): void;

    destroy(): void;
}

export interface Layout {
    readonly gap_inner: number;

    readonly gap_inner_half: number;

    tab_height(): number;

    manually_moved(): boolean;

    place(window: WindowId, parent: Fork, rect: Mtk.Rectangle): void;

    restack(leaf: NodeLeaf, parent: Fork): void;
}

export class NodeLeaf {
    rect: Mtk.Rectangle | null = null;
    parent: Fork | null = null;

    private readonly _windows: Array<ShatterWindow>;
    private _active: ShatterWindow;
    private _prev_active: ShatterWindow | null = null;
    private _bar: TabBar | null = null;

    constructor(window: ShatterWindow) {
        this._windows = [window];
        this._active = window;
    }

    toJson(): LeafJson {
        return {
            kind: 'leaf',
            tabbed: this.tabbed,
            ids: this.windows.map(window => window.id),
            active: this.active.id,
            rect: this.rect ? rectToJson(this.rect) : undefined,
        };
    }

    /** Without its tabs; null once none of its windows are open any more */
    static fromJson(json: LeafJson, window_of: (id: WindowId) => ShatterWindow | null): NodeLeaf | null {
        const windows = json.ids.map(window_of).filter(window => window !== null);
        const active = window_of(json.active) ?? windows[0];
        if (!active) return null;

        // Built around its active window, so it has no tab that was active before it
        const leaf = new NodeLeaf(active);
        const at = windows.indexOf(active);
        for (const window of windows.slice(0, at).toReversed()) leaf.insert(null, window, false);
        for (const window of windows.slice(at + 1)) leaf.insert(null, window, true);
        leaf.rect = json.rect ? rectFromJson(json.rect) : null;
        return leaf;
    }

    /** The tab bar, which the leaf has exactly while it has tabs */
    get bar(): TabBar | null {
        return this._bar;
    }

    get tabbed(): boolean {
        return this._bar !== null;
    }

    /** Gives the leaf tabs, and a bar made for it, unless it has them */
    give_tabs(make_bar: (leaf: NodeLeaf) => TabBar) {
        if (!this._bar) this._bar = make_bar(this);
    }

    /** Takes the leaf's tabs, and destroys its bar */
    take_tabs() {
        this._bar?.destroy();
        this._bar = null;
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

    find(window_id: WindowId): number | null {
        const idx = this._windows.findIndex(other => window_id === other.id);
        return idx === -1 ? null : idx;
    }

    activate(tabs: TabBars | null, window_id: WindowId) {
        const idx = this.find(window_id);
        const window = idx === null ? undefined : this._windows[idx];
        if (!window) return;

        if (this._active !== window) {
            this._prev_active = this._active;
            this._active = window;
        }

        tabs?.update_stack(this);
    }

    insert(tabs: TabBars | null, window: ShatterWindow, at_end: boolean) {
        if (at_end) {
            this._windows.push(window);
        } else {
            this._windows.unshift(window);
        }
        this.parent?.hold_window(this, window);

        tabs?.update_stack(this);
    }

    remove(tabs: TabBars | null, window_id: WindowId): number | null {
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

        tabs?.update_stack(this);
        return idx;
    }

    replace(tabs: TabBars | null, old: WindowId, window: ShatterWindow) {
        const idx = this.find(old);
        const previous = idx === null ? undefined : this._windows[idx];
        if (idx === null || !previous) return;

        this._windows[idx] = window;
        this.parent?.hold_window(this, window);
        // A window that replaced itself stays linked
        if (this.find(old) === null) this.parent?.let_go_window(this, previous);
        if (this._active === previous) this._active = window;
        if (this._prev_active === previous) this._prev_active = window;

        tabs?.update_stack(this);
    }

    move_left(tabs: TabBars | null, window_id: WindowId): boolean {
        const idx = this.find(window_id);
        if (idx === null) return false;

        if (idx === 0) {
            this.remove(tabs, window_id);
            return false;
        }

        this.swap(tabs, idx - 1, idx);
        return true;
    }

    move_right(tabs: TabBars | null, window_id: WindowId): boolean {
        const idx = this.find(window_id);
        if (idx === null) return false;

        if (idx === this._windows.length - 1) {
            this.remove(tabs, window_id);
            return false;
        }

        this.swap(tabs, idx + 1, idx);
        return true;
    }

    has(window_id: WindowId): boolean {
        return this._windows.some(other => window_id === other.id);
    }

    /** The window of a leaf without tabs, which holds only that one */
    lone_window(): ShatterWindow | null {
        return this.tabbed ? null : (this._windows[0] ?? null);
    }

    /** The smallest size this leaf can have: its windows' largest, and its tab bar's height */
    minimum_size(layout: Layout): [number, number] {
        if (!this.tabbed) return this._windows[0]!.minimum_size();

        let width = 0;
        let height = 0;
        for (const window of this._windows) {
            const [window_width, window_height] = window.minimum_size();
            width = Math.max(width, window_width);
            height = Math.max(height, window_height);
        }
        return [width, height + layout.tab_height()];
    }

    /** Calculates the future arrangement of the windows in this leaf */
    measure(layout: Layout, parent: Fork, area: Mtk.Rectangle) {
        this.rect = area.copy();
        if (this.tabbed) {
            const tab_height = layout.tab_height();
            this.rect.y = Math.trunc(this.rect.y + tab_height);
            this.rect.height = Math.trunc(this.rect.height - tab_height);
        }

        for (const window of this._windows) {
            layout.place(window.id, parent, this.tabbed ? this.rect : this.rect.copy());
        }

        if (this.tabbed) layout.restack(this, parent);
    }

    private swap(tabs: TabBars | null, from: number, to: number) {
        const a = this._windows[from];
        const b = this._windows[to];
        if (a === undefined || b === undefined) return;

        this._windows[from] = b;
        this._windows[to] = a;
        tabs?.update_stack(this);
    }
}

export type LeafJson = {
    kind: 'leaf';
    tabbed: boolean;
    ids: Array<WindowId>;
    active: WindowId;
    rect?: MtkRectangleJson;
};

export type NodeJson = ForkJson | LeafJson;
