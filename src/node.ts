import Mtk from 'gi://Mtk';

import type { Entity } from './ecs.js';
import type { Ext } from './extension.js';
import type { Forest } from './forest.js';
import type { Fork } from './fork.js';

import * as Ecs from './ecs.js';
import { GShatterWindow } from './gnome/g_shatter_window.js';
import { TAB_HEIGHT_UNSCALED } from './stack.js';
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

export interface NodeStack {
    kind: NodeKind.STACK;
    idx: number;
    windows: Array<GShatterWindow>;
    active: GShatterWindow;
    prev_active: GShatterWindow | null;
    rect: Mtk.Rectangle | null;
    parent: Fork | null;
}

export function window_set(node: NodeWindow, window: GShatterWindow) {
    const previous = node.window;
    node.window = window;
    node.parent?.hold_window(node, window);
    node.parent?.let_go_window(node, previous);
}

export interface TabBars {
    update_stack(stack: NodeStack): void;
}

function sync_tabs(tabs: TabBars | null, node: NodeStack) {
    tabs?.update_stack(node);
}

export function stack_find(node: NodeStack, entity: Entity) {
    const idx = node.windows.findIndex(other => Ecs.entity_eq(entity, other.entity));
    return idx === -1 ? null : idx;
}

export function stack_activate(tabs: TabBars | null, node: NodeStack, entity: Entity) {
    const idx = stack_find(node, entity);
    const window = idx === null ? undefined : node.windows[idx];
    if (!window) return;

    if (node.active !== window) {
        node.prev_active = node.active;
        node.active = window;
    }

    sync_tabs(tabs, node);
}

export function stack_insert(tabs: TabBars | null, node: NodeStack, window: GShatterWindow, at_end: boolean) {
    if (at_end) {
        node.windows.push(window);
    } else {
        node.windows.unshift(window);
    }
    node.parent?.hold_window(node, window);

    sync_tabs(tabs, node);
}

/** Removes a window from a stack */
export function stack_remove(tabs: TabBars | null, node: NodeStack, entity: Entity): number | null {
    const idx = stack_find(node, entity);
    if (idx === null) return null;

    const [window] = node.windows.splice(idx, 1);
    if (!window) return null;
    node.parent?.let_go_window(node, window);

    if (node.prev_active === window) node.prev_active = null;

    if (node.active === window) {
        const next = node.prev_active ?? node.windows[Math.min(idx, node.windows.length - 1)];
        if (next) node.active = next;
        node.prev_active = null;
    }

    sync_tabs(tabs, node);
    return idx;
}

export function stack_replace(tabs: TabBars | null, node: NodeStack, old: Entity, window: GShatterWindow) {
    const idx = stack_find(node, old);
    const previous = idx === null ? undefined : node.windows[idx];
    if (idx === null || !previous) return;

    node.windows[idx] = window;
    node.parent?.hold_window(node, window);
    // A window that replaced itself stays linked
    if (stack_find(node, old) === null) node.parent?.let_go_window(node, previous);
    if (node.active === previous) node.active = window;
    if (node.prev_active === previous) node.prev_active = window;

    sync_tabs(tabs, node);
}

function stack_swap(tabs: TabBars | null, node: NodeStack, from: number, to: number) {
    const a = node.windows[from];
    const b = node.windows[to];
    if (a === undefined || b === undefined) return;

    node.windows[from] = b;
    node.windows[to] = a;
    sync_tabs(tabs, node);
}

/** Move the window in a stack to the left, and detach if it it as the end. */
export function stack_move_left(tabs: TabBars | null, node: NodeStack, entity: Entity): boolean {
    const idx = stack_find(node, entity);
    if (idx === null) return false;

    if (idx === 0) {
        stack_remove(tabs, node, entity);
        return false;
    }

    stack_swap(tabs, node, idx - 1, idx);
    return true;
}

/** Move the window in a stack to the right, and detach if it is at the end. */
export function stack_move_right(tabs: TabBars | null, node: NodeStack, entity: Entity): boolean {
    const idx = stack_find(node, entity);
    if (idx === null) return false;

    if (idx === node.windows.length - 1) {
        stack_remove(tabs, node, entity);
        return false;
    }

    stack_swap(tabs, node, idx + 1, idx);
    return true;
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
        if (windows.length === 0) return null;
        return new Node<NodeStack>({
            kind: NodeKind.STACK,
            idx: json.idx,
            windows,
            active: window_of(json.active) ?? windows[0]!,
            prev_active: null,
            rect: json.rect ? rectFromJson(json.rect) : null,
            parent: null,
        });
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
        return new Node({
            kind: NodeKind.STACK,
            windows: [window],
            active: window,
            prev_active: null,
            idx,
            rect: null,
            parent: null,
        });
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
                const fork = this.inner.fork;
                if (!fork.detached) {
                    fork.measure(tiler, ext, area, record);
                }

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
