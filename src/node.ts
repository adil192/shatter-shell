import Mtk from 'gi://Mtk';

import type { Entity } from './ecs.js';
import type { Ext } from './extension.js';
import type { Forest } from './forest.js';
import type { Fork } from './fork.js';
import type { GShatterWindow } from './gnome/g_shatter_window.js';

import * as Ecs from './ecs.js';
import { Leaf, type LeafJson } from './leaf.js';
import { TAB_HEIGHT_UNSCALED } from './stack_tab_bar.js';

export enum NodeKind {
    FORK = 1,
    LEAF = 3,
}

export interface NodeFork {
    kind: NodeKind.FORK;
    fork: Fork;
}

export type NodeADT = NodeFork | Leaf;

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

        return this.inner.toJson();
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
