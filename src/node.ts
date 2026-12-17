import Mtk from 'gi://Mtk';

import type { Entity } from './ecs.js';
import type { Ext } from './extension.js';
import type { Forest } from './forest.js';
import type { Fork } from './fork.js';

import * as Ecs from './ecs.js';
import { GShatterWindow } from './gnome/g_shatter_window.js';
import { Leaf } from './leaf.js';
import { TAB_HEIGHT_UNSCALED } from './stack_tab_bar.js';
import { MtkRectangleJson, rectFromJson, rectToJson } from './utils.js';

export enum NodeKind {
    FORK = 1,
    LEAF = 3,
}

export interface NodeFork {
    kind: NodeKind.FORK;
    fork: Fork;
}

export type NodeADT = NodeFork | Leaf;

export type LeafJson = {
    kind: NodeKind.LEAF;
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
            kind: NodeKind.LEAF,
            idx,
            entities: windows.map(window => window.entity),
            active: active.entity,
            rect: rect ? rectToJson(rect) : undefined,
        };
    }

    /** Without its tabs; null once none of its windows are open any more */
    static fromJson(json: LeafJson, window_of: (entity: Entity) => GShatterWindow | null): Node<Leaf> | null {
        const windows = json.entities.map(window_of).filter(window => window !== null);
        const active = window_of(json.active) ?? windows[0];
        if (!active) return null;

        // Built around its active window, so it has no tab that was active before it
        const leaf = new Leaf(active);
        const at = windows.indexOf(active);
        for (const window of windows.slice(0, at).toReversed()) leaf.insert(window, false);
        for (const window of windows.slice(at + 1)) leaf.insert(window, true);
        leaf.idx = json.idx;
        leaf.rect = json.rect ? rectFromJson(json.rect) : null;
        return new Node(leaf);
    }

    /** Create a fork variant of a `Node` */
    static fork(fork: Fork): Node<NodeFork> {
        return new Node({ kind: NodeKind.FORK, fork });
    }

    static window(window: GShatterWindow): Node<Leaf> {
        return new Node(new Leaf(window));
    }

    is_leaf(): this is Node<Leaf> {
        return this.inner.kind === NodeKind.LEAF;
    }

    has(entity: Entity): this is Node<Leaf> {
        return this.is_leaf() && this.inner.windows.some(other => Ecs.entity_eq(entity, other.entity));
    }

    /** Asks if this fork is the fork we are looking for */
    is_fork(entity: Entity): boolean {
        return this.inner.kind === NodeKind.FORK && Ecs.entity_eq(this.inner.fork.entity, entity);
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
            case NodeKind.LEAF:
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
