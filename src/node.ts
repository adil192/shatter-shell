import Mtk from 'gi://Mtk';

import type { TabBar } from './core/tab_bar.js';
import type { Entity } from './ecs.js';
import type { Ext } from './extension.js';
import type { Forest } from './forest.js';
import type { Fork } from './fork.js';

import * as Ecs from './ecs.js';
import { GShatterWindow } from './gnome/g_shatter_window.js';
import { TAB_HEIGHT_UNSCALED } from './stack_tab_bar.js';
import { MtkRectangleJson, rectFromJson, rectToJson } from './utils.js';

/** A node is either a fork, a window, or a stack. */
export enum NodeKind {
    FORK = 1,
    WINDOW = 2,
    STACK = 3,
}

export interface NodeFork {
    kind: NodeKind.FORK;
    fork: Fork;
}

/** Identifies this node as a window */
export interface NodeWindow {
    kind: NodeKind.WINDOW;
    window: GShatterWindow;
    parent: Fork | null;
}

export function window_set(node: NodeWindow, window: GShatterWindow) {
    const previous = node.window;
    node.window = window;
    node.parent?.hold_window(node, window);
    node.parent?.let_go_window(node, previous);
}

/** Windows shown one at a time, under a tab bar */
export class NodeStack {
    readonly kind: NodeKind.STACK = NodeKind.STACK;
    idx: number;
    rect: Mtk.Rectangle | null = null;
    parent: Fork | null = null;

    private readonly _windows: Array<GShatterWindow>;
    private _active: GShatterWindow;
    private _prev_active: GShatterWindow | null = null;
    private _tab_bar: TabBar | null = null;

    constructor(window: GShatterWindow, idx: number) {
        this._windows = [window];
        this._active = window;
        this.idx = idx;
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

    get tab_bar(): TabBar | null {
        return this._tab_bar;
    }

    /** Gives the stack a tab bar, made for it, unless it has one */
    create_tab_bar(make: (stack: NodeStack) => TabBar) {
        if (!this._tab_bar) this._tab_bar = make(this);
    }

    /** Takes the stack's tab bar away, and destroys it */
    destroy_tab_bar() {
        this._tab_bar?.destroy();
        this._tab_bar = null;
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

        this._tab_bar?.update();
    }

    insert(window: GShatterWindow, at_end: boolean) {
        if (at_end) {
            this._windows.push(window);
        } else {
            this._windows.unshift(window);
        }
        this.parent?.hold_window(this, window);

        this._tab_bar?.update();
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

        this._tab_bar?.update();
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

        this._tab_bar?.update();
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
        this._tab_bar?.update();
    }
}

export type NodeLeaf = NodeWindow | NodeStack;

export type NodeADT = NodeFork | NodeWindow | NodeStack;

export type LeafJson =
    | { kind: NodeKind.WINDOW; entity: Entity }
    | { kind: NodeKind.STACK; idx: number; entities: Array<Entity>; active: Entity; rect?: MtkRectangleJson };

export type NodeJson = { kind: NodeKind.FORK; entity: Entity } | LeafJson;

/** A tiling node may either refer to a window entity, or another fork entity */
export class Node<T extends NodeADT = NodeADT> {
    /** The actual data for this node */
    inner: T;

    constructor(inner: T) {
        this.inner = inner;
    }

    toJson(): NodeJson {
        switch (this.inner.kind) {
            case NodeKind.FORK:
                return { kind: NodeKind.FORK, entity: this.inner.fork.entity };
            case NodeKind.WINDOW:
                return { kind: NodeKind.WINDOW, entity: this.inner.window.entity };
            case NodeKind.STACK:
                const { idx, windows, active, rect } = this.inner;
                return {
                    kind: NodeKind.STACK,
                    idx,
                    entities: windows.map(window => window.entity),
                    active: active.entity,
                    rect: rect ? rectToJson(rect) : undefined,
                };
        }
    }

    /** null once none of its windows are open any more */
    static fromJson(json: LeafJson, window_of: (entity: Entity) => GShatterWindow | null): Node | null {
        if (json.kind === NodeKind.WINDOW) {
            const window = window_of(json.entity);
            return window ? Node.window(window) : null;
        }

        const windows = json.entities.map(window_of).filter(window => window !== null);
        const active = window_of(json.active) ?? windows[0];
        if (!active) return null;

        // Built around its active window, so it has no tab that was active before it
        const stack = new NodeStack(active, json.idx);
        const at = windows.indexOf(active);
        for (const window of windows.slice(0, at).toReversed()) stack.insert(window, false);
        for (const window of windows.slice(at + 1)) stack.insert(window, true);
        stack.rect = json.rect ? rectFromJson(json.rect) : null;
        return new Node(stack);
    }

    /** Create a fork variant of a `Node` */
    static fork(fork: Fork): Node<NodeFork> {
        return new Node({ kind: NodeKind.FORK, fork });
    }

    /** Create the window variant of a `Node` */
    static window(window: GShatterWindow): Node<NodeWindow> {
        return new Node({ kind: NodeKind.WINDOW, window, parent: null });
    }

    static stacked(window: GShatterWindow, idx: number): Node<NodeStack> {
        return new Node(new NodeStack(window, idx));
    }

    has(entity: Entity): boolean {
        return this.is_window(entity) || this.is_in_stack(entity);
    }

    /** Check if the entity exists as a child of this stack */
    is_in_stack(entity: Entity): this is Node<T> & { inner: NodeStack } {
        if (this.inner.kind === NodeKind.STACK) {
            for (const compare of this.inner.windows) {
                if (Ecs.entity_eq(entity, compare.entity)) return true;
            }
        }

        return false;
    }

    /** Asks if this fork is the fork we are looking for */
    is_fork(entity: Entity): boolean {
        return this.inner.kind === NodeKind.FORK && Ecs.entity_eq(this.inner.fork.entity, entity);
    }

    /** Asks if this window is the window we are looking for */
    is_window(entity: Entity): boolean {
        return this.inner.kind === NodeKind.WINDOW && Ecs.entity_eq(this.inner.window.entity, entity);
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
            case NodeKind.WINDOW:
                record(this.inner.window.entity, parent, area.copy());
                break;
            case NodeKind.STACK:
                const tab_height = ext.sizes.scale * TAB_HEIGHT_UNSCALED;

                this.inner.rect = area.copy();
                this.inner.rect.y += tab_height;
                this.inner.rect.height -= tab_height;

                for (const window of this.inner.windows) {
                    record(window.entity, parent, this.inner.rect);
                }

                if (ext.gnome_forest) {
                    ext.gnome_forest.forest.stack_updates.push([this.inner, parent]);
                }
        }
    }
}
