import Mtk from 'gi://Mtk';

import type { TabBar } from './core/tab_bar.js';
import type { Entity } from './ecs.js';
import type { Ext } from './extension.js';
import type { Forest } from './forest.js';
import type { Fork } from './fork.js';

import * as Ecs from './ecs.js';
import { GShatterWindow } from './gnome/g_shatter_window.js';
import { TAB_HEIGHT_UNSCALED } from './stack.js';
import { MtkRectangleJson, rectFromJson, rectToJson } from './utils.js';

export enum NodeKind {
    FORK = 1,
    STACK = 3,
}

export interface NodeFork {
    kind: NodeKind.FORK;
    fork: Fork;
}

/** A window, or windows shown one at a time under a tab bar */
export class NodeStack {
    readonly kind: NodeKind.STACK = NodeKind.STACK;
    idx: number | null = null;
    rect: Mtk.Rectangle | null = null;
    parent: Fork | null = null;

    private readonly _windows: Array<GShatterWindow>;
    private _active: GShatterWindow;
    private _prev_active: GShatterWindow | null = null;
    private _bar: TabBar | null = null;

    constructor(window: GShatterWindow) {
        this._windows = [window];
        this._active = window;
    }

    get windows(): ReadonlyArray<GShatterWindow> {
        return this._windows;
    }

    get active(): GShatterWindow {
        return this._active;
    }

    get prev_active(): GShatterWindow | null {
        return this._prev_active;
    }

    /** The tab bar, which the leaf has exactly while it has tabs */
    get bar(): TabBar | null {
        return this._bar;
    }

    get tabbed(): boolean {
        return this._bar !== null;
    }

    /** Gives the leaf tabs, and a bar made for it, unless it has them */
    give_tabs(make_bar: (stack: NodeStack) => TabBar) {
        if (!this._bar) this._bar = make_bar(this);
    }

    /** Takes the leaf's tabs, and destroys its bar */
    take_tabs() {
        this._bar?.destroy();
        this._bar = null;
    }

    find(entity: Entity): number | null {
        const idx = this._windows.findIndex(other => Ecs.entity_eq(entity, other.entity));
        return idx === -1 ? null : idx;
    }

    activate(entity: Entity) {
        const idx = this.find(entity);
        const window = idx === null ? undefined : this._windows[idx];
        if (!window) return;

        if (this._active !== window) {
            this._prev_active = this._active;
            this._active = window;
        }

        this._bar?.update();
    }

    insert(window: GShatterWindow, at_end: boolean) {
        if (at_end) {
            this._windows.push(window);
        } else {
            this._windows.unshift(window);
        }
        this.parent?.hold_window(this, window);

        this._bar?.update();
    }

    remove(entity: Entity): number | null {
        const idx = this.find(entity);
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

        this._bar?.update();
        return idx;
    }

    replace(old: Entity, window: GShatterWindow) {
        const idx = this.find(old);
        const previous = idx === null ? undefined : this._windows[idx];
        if (idx === null || !previous) return;

        this._windows[idx] = window;
        this.parent?.hold_window(this, window);
        // A window that replaced itself stays linked
        if (this.find(old) === null) this.parent?.let_go_window(this, previous);
        if (this._active === previous) this._active = window;
        if (this._prev_active === previous) this._prev_active = window;

        this._bar?.update();
    }

    /** Moves a window left in the stack, or out of it at the left end */
    move_left(entity: Entity): boolean {
        const idx = this.find(entity);
        if (idx === null) return false;

        if (idx === 0) {
            this.remove(entity);
            return false;
        }

        this.swap(idx - 1, idx);
        return true;
    }

    /** Moves a window right in the stack, or out of it at the right end */
    move_right(entity: Entity): boolean {
        const idx = this.find(entity);
        if (idx === null) return false;

        if (idx === this._windows.length - 1) {
            this.remove(entity);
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
        this._bar?.update();
    }
}

export type NodeADT = NodeFork | NodeStack;

export type LeafJson = {
    kind: NodeKind.STACK;
    idx: number | null;
    entities: Array<Entity>;
    active: Entity;
    rect?: MtkRectangleJson;
};

export type NodeJson = { kind: NodeKind.FORK; entity: Entity } | LeafJson;

/** A tiling node may either refer to a window entity, or another fork entity */
export class Node<T extends NodeADT = NodeADT> {
    /** The actual data for this node */
    inner: T;

    constructor(inner: T) {
        this.inner = inner;
    }

    toJson(): NodeJson {
        if (this.inner.kind === NodeKind.FORK) return { kind: NodeKind.FORK, entity: this.inner.fork.entity };

        const { idx, windows, active, rect } = this.inner;
        return {
            kind: NodeKind.STACK,
            idx,
            entities: windows.map(window => window.entity),
            active: active.entity,
            rect: rect ? rectToJson(rect) : undefined,
        };
    }

    /** Without its tabs; null once none of its windows are open any more */
    static fromJson(json: LeafJson, window_of: (entity: Entity) => GShatterWindow | null): Node<NodeStack> | null {
        const windows = json.entities.map(window_of).filter(window => window !== null);
        const active = window_of(json.active) ?? windows[0];
        if (!active) return null;

        // Built around its active window, so it has no tab that was active before it
        const stack = new NodeStack(active);
        const at = windows.indexOf(active);
        for (const window of windows.slice(0, at).toReversed()) stack.insert(window, false);
        for (const window of windows.slice(at + 1)) stack.insert(window, true);
        stack.idx = json.idx;
        stack.rect = json.rect ? rectFromJson(json.rect) : null;
        return new Node(stack);
    }

    /** Create a fork variant of a `Node` */
    static fork(fork: Fork): Node<NodeFork> {
        return new Node({ kind: NodeKind.FORK, fork });
    }

    static window(window: GShatterWindow): Node<NodeStack> {
        return new Node(new NodeStack(window));
    }

    is_leaf(): this is Node<NodeStack> {
        return this.inner.kind === NodeKind.STACK;
    }

    has(entity: Entity): this is Node<NodeStack> {
        return this.is_leaf() && this.inner.windows.some(other => Ecs.entity_eq(entity, other.entity));
    }

    is_in_stack(entity: Entity): this is Node<NodeStack> {
        return this.has(entity) && this.inner.tabbed;
    }

    /** Asks if this fork is the fork we are looking for */
    is_fork(entity: Entity): boolean {
        return this.inner.kind === NodeKind.FORK && Ecs.entity_eq(this.inner.fork.entity, entity);
    }

    is_window(entity: Entity): this is Node<NodeStack> {
        return this.has(entity) && !this.inner.tabbed;
    }

    lone_window(): GShatterWindow | null {
        return this.is_leaf() && !this.inner.tabbed ? (this.inner.windows[0] ?? null) : null;
    }

    /** Calculates the future arrangement of windows in this node */
    measure(
        tiler: Forest,
        ext: Ext,
        parent: Entity,
        area: Mtk.Rectangle,
        record: (win: Entity, parent: Entity, area: Mtk.Rectangle) => void,
    ) {
        switch (this.inner.kind) {
            case NodeKind.FORK:
                this.inner.fork.measure(tiler, ext, area, record);
                break;
            case NodeKind.STACK:
                this.inner.rect = area.copy();
                if (this.inner.tabbed) {
                    const tab_height = ext.sizes.scale * TAB_HEIGHT_UNSCALED;
                    this.inner.rect.y += tab_height;
                    this.inner.rect.height -= tab_height;
                }

                for (const window of this.inner.windows) {
                    record(window.entity, parent, this.inner.tabbed ? this.inner.rect : this.inner.rect.copy());
                }

                if (this.inner.tabbed && ext.gnome_forest) {
                    ext.gnome_forest.forest.stack_updates.push([this.inner, parent]);
                }
        }
    }
}
