import Mtk from 'gi://Mtk';

import type { Layout } from './layout.js';
import type { ShatterWindow } from './shatter_window.js';
import type { Tree } from './tree.js';

import { Fork, type ForkJson } from './fork.js';
import { Leaf, type LeafJson } from './leaf.js';

export enum NodeKind {
    FORK = 1,
    LEAF = 3,
}

export interface NodeFork {
    kind: NodeKind.FORK;
    fork: Fork;
}

export type NodeADT = NodeFork | Leaf;

export type NodeJson = { kind: NodeKind.FORK; fork: ForkJson } | LeafJson;

export class Node<T extends NodeADT = NodeADT> {
    /** The actual data for this node */
    inner: T;

    constructor(inner: T) {
        this.inner = inner;
    }

    toJson(): NodeJson {
        if (this.inner.kind === NodeKind.FORK) {
            return { kind: NodeKind.FORK, fork: this.inner.fork.toJson() };
        }

        return this.inner.toJson();
    }

    static fromJson(
        json: NodeJson,
        tree: Tree,
        window_of: (id: WindowID) => ShatterWindow | null,
        revived: Map<number, Fork>,
    ): Node | null {
        if (json.kind === NodeKind.FORK) return Fork.fromJson(json.fork, tree, window_of, revived);

        const leaf = Leaf.fromJson(json, window_of);
        return leaf ? new Node(leaf) : null;
    }

    /** Create a fork variant of a `Node` */
    static fork(fork: Fork): Node<NodeFork> {
        return new Node({ kind: NodeKind.FORK, fork });
    }

    static window(window: ShatterWindow): Node<Leaf> {
        return new Node(new Leaf(window));
    }

    is_leaf(): this is Node<Leaf> {
        return this.inner.kind === NodeKind.LEAF;
    }

    has(window: ShatterWindow): this is Node<Leaf> {
        return this.is_leaf() && this.inner.windows.includes(window);
    }

    /** Asks if this fork is the fork we are looking for */
    is_fork(fork: Fork): boolean {
        return this.inner.kind === NodeKind.FORK && this.inner.fork === fork;
    }

    /** Moves this node's windows into the area */
    lay_out(layout: Layout, area: Mtk.Rectangle) {
        switch (this.inner.kind) {
            case NodeKind.FORK:
                this.inner.fork.lay_out(layout, area);
                break;
            case NodeKind.LEAF:
                this.inner.rect = area.copy();
                if (this.inner.tabbed) {
                    const tab_height = layout.tab_height();
                    this.inner.rect.y = Math.trunc(this.inner.rect.y + tab_height);
                    this.inner.rect.height = Math.trunc(this.inner.rect.height - tab_height);
                }

                for (const window of this.inner.windows) {
                    window.move(this.inner.tabbed ? this.inner.rect : this.inner.rect.copy());
                }

                this.inner.tab_bar?.redraw();
        }
    }
}
