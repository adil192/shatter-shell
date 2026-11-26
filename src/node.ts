import Mtk from 'gi://Mtk';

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

export interface NodeStack {
    kind: NodeKind.STACK;
    tabbed: boolean;
    idx: number | null;
    windows: Array<GShatterWindow>;
    active: GShatterWindow;
    prev_active: GShatterWindow | null;
    rect: Mtk.Rectangle | null;
    parent: Fork | null;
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

export type NodeADT = NodeFork | NodeStack;

export type LeafJson = {
    kind: NodeKind.STACK;
    tabbed: boolean;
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

        const { tabbed, idx, windows, active, rect } = this.inner;
        return {
            kind: NodeKind.STACK,
            tabbed,
            idx,
            entities: windows.map(window => window.entity),
            active: active.entity,
            rect: rect ? rectToJson(rect) : undefined,
        };
    }

    /** null once none of its windows are open any more */
    static fromJson(json: LeafJson, window_of: (entity: Entity) => GShatterWindow | null): Node<NodeStack> | null {
        const windows = json.entities.map(window_of).filter(window => window !== null);
        if (windows.length === 0) return null;
        return new Node<NodeStack>({
            kind: NodeKind.STACK,
            tabbed: json.tabbed,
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

    static window(window: GShatterWindow): Node<NodeStack> {
        return new Node({
            kind: NodeKind.STACK,
            tabbed: false,
            idx: null,
            windows: [window],
            active: window,
            prev_active: null,
            rect: null,
            parent: null,
        });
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
                const fork = this.inner.fork;
                if (!fork.detached) {
                    fork.measure(tiler, ext, area, record);
                }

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
