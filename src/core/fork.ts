import Mtk from 'gi://Mtk';

import type { Layout } from './layout.js';
import type { LayoutSizes } from './layout_sizes.js';
import type { Leaf } from './leaf.js';
import type { ShatterWindow } from './shatter_window.js';
import type { Tree } from './tree.js';

import { rectToJson, rectFromJson, type MtkRectangleJson } from './geom.js';
import { Node, NodeKind, type NodeJson } from './node.js';
import { Orientation } from './orientation.js';

const XPOS = 'x' as const;
const YPOS = 'y' as const;
const WIDTH = 'width' as const;
const HEIGHT = 'height' as const;

export type ForkJson = {
    id: number;
    left: NodeJson;
    right?: NodeJson;
    area: MtkRectangleJson;
    length_left: number;
    prev_length_left: number;
    prev_ratio: number;
    minimum_ratio: number;
    orientation: Orientation;
    orientation_changed: boolean;
    smart_gapped: boolean;
    n_toggled: number;
};

let next_fork_id = 1;

/**
 * A tiling fork contains two children nodes.
 *
 * These nodes may either be windows, or sub-forks. Only a tree's root fork may have one child, its left.
 */
export class Fork {
    private _left: Node;
    private _right: Node | null;

    parent: Fork | null = null;

    area: Mtk.Rectangle;

    readonly id: number = next_fork_id++;

    private _detached = false;
    readonly tree: Tree;
    length_left: number;
    prev_length_left: number;
    prev_ratio: number = 0.5;
    minimum_ratio: number = 0.1;
    orientation;

    orientation_changed: boolean = false;

    smart_gapped: boolean = false;

    /** Tracks toggle count so that we may swap branches when toggled twice */
    private n_toggled: number = 0;

    constructor(left: Node, right: Node | null, area: Mtk.Rectangle, tree: Tree, orientation = Orientation.HORIZONTAL) {
        this.area = area;
        this._left = left;
        this._right = right;
        this.hold(left);
        if (right) this.hold(right);
        this.tree = tree;
        this.length_left = orientation === Orientation.HORIZONTAL ? this.area.width / 2 : this.area.height / 2;
        this.prev_length_left = this.length_left;
        this.orientation = orientation;
    }

    get is_root(): boolean {
        return !this._detached && this.tree.root === this;
    }

    get workspace(): WorkspaceID {
        return this.tree.index();
    }

    set workspace(workspace: WorkspaceID) {
        this.tree.move_to(workspace);
    }

    get monitor(): MonitorID {
        return this.tree.monitor;
    }

    set monitor(monitor: MonitorID) {
        this.tree.monitor = monitor;
    }

    get on_primary_display(): boolean {
        return this.tree.on_primary_display;
    }

    set on_primary_display(primary: boolean) {
        this.tree.on_primary_display = primary;
    }

    toJson(): ForkJson {
        return {
            id: this.id,
            left: this.left.toJson(),
            right: this.right?.toJson(),
            area: rectToJson(this.area),
            length_left: this.length_left,
            prev_length_left: this.prev_length_left,
            prev_ratio: this.prev_ratio,
            minimum_ratio: this.minimum_ratio,
            orientation: this.orientation,
            orientation_changed: this.orientation_changed,
            smart_gapped: this.smart_gapped,
            n_toggled: this.n_toggled,
        };
    }

    /**
     * Null once none of its windows are open any more, and only the other branch if one
     * branch's windows are all closed, unless it's the root. Fills `revived` with each
     * revived fork by the id it was saved with.
     */
    static fromJson(
        json: ForkJson,
        tree: Tree,
        window_of: (id: WindowID) => ShatterWindow | null,
        revived: Map<number, Fork>,
        is_root = false,
    ): Node | null {
        let left = Node.fromJson(json.left, tree, window_of, revived);
        let right = json.right ? Node.fromJson(json.right, tree, window_of, revived) : null;
        const kept = left ? json.left : json.right;
        if (right && !left) {
            // Swap so that left is not null
            left = right;
            right = null;
        }

        if (!left || (!right && !is_root)) {
            return left;
        }

        // A root that keeps only a fork takes that fork's branches, as detaching does
        if (!right && left.inner.kind === NodeKind.FORK) {
            const child = left.inner.fork;
            left = child.left;
            right = child.right;
            if (kept?.kind === NodeKind.FORK) revived.delete(kept.fork.id);
        }

        const fork = new Fork(left, right, rectFromJson(json.area), tree, json.orientation);
        fork.length_left = json.length_left;
        fork.prev_length_left = json.prev_length_left;
        fork.prev_ratio = json.prev_ratio;
        fork.minimum_ratio = json.minimum_ratio;
        fork.orientation_changed = json.orientation_changed;
        fork.smart_gapped = json.smart_gapped;
        fork.n_toggled = json.n_toggled;
        revived.set(json.id, fork);
        return Node.fork(fork);
    }

    get left(): Node {
        return this._left;
    }

    set left(branch: Node) {
        const previous = this._left;
        this._left = branch;
        this.replaced(previous, branch);
    }

    get right(): Node | null {
        return this._right;
    }

    set right(branch: Node | null) {
        const previous = this._right;
        this._right = branch;
        this.replaced(previous, branch);
    }

    get detached(): boolean {
        return this._detached;
    }

    destroy() {
        this._detached = true;
        this.let_go(this._left);
        if (this._right) this.let_go(this._right);
    }

    hold_window(leaf: Leaf, window: ShatterWindow) {
        window.leaf = leaf;
    }

    let_go_window(leaf: Leaf, window: ShatterWindow) {
        if (window.leaf === leaf) window.leaf = null;
    }

    private replaced(previous: Node | null, branch: Node | null) {
        if (branch) this.hold(branch);
        if (previous && previous !== this._left && previous !== this._right) this.let_go(previous);
    }

    private hold(branch: Node) {
        const inner = branch.inner;
        switch (inner.kind) {
            case NodeKind.FORK:
                inner.fork.parent = this;
                break;
            case NodeKind.LEAF:
                inner.parent = this;
                for (const window of inner.windows) this.hold_window(inner, window);
                break;
        }
    }

    private let_go(branch: Node) {
        const inner = branch.inner;
        if (inner.kind === NodeKind.FORK) {
            if (inner.fork.parent === this) inner.fork.parent = null;
            return;
        }
        if (inner.parent !== this) return;
        inner.parent = null;
        for (const window of inner.windows) this.let_go_window(inner, window);
    }

    /** The calculated left area of this fork */
    area_of_left(sizes: LayoutSizes): Mtk.Rectangle {
        let { x, y, width, height } = this.area;
        if (this.is_horizontal()) {
            width = this.length_left - sizes.gap_inner_half;
        } else {
            height = this.length_left - sizes.gap_inner_half;
        }
        return new Mtk.Rectangle({ x, y, width, height });
    }

    /** The calculated right area of this fork */
    area_of_right(sizes: LayoutSizes): Mtk.Rectangle {
        let { x, y, width, height } = this.area;
        if (this.is_horizontal()) {
            x = x + this.length_left + sizes.gap_inner_half;
            width = width - this.length_left - sizes.gap_inner_half;
        } else {
            y = y + this.length_left + sizes.gap_inner_half;
            height = height - this.length_left - sizes.gap_inner_half;
        }
        return new Mtk.Rectangle({ x, y, width, height });
    }

    depth(): number {
        return this.is_horizontal() ? this.area.height : this.area.width;
    }

    find_branch(window: ShatterWindow): Node | null {
        if (this.left.has(window)) {
            return this.left;
        } else if (this.right?.has(window)) {
            return this.right;
        } else {
            return null;
        }
    }

    /** The window beside `window`, when each branch is a window without tabs */
    sibling_of(window: ShatterWindow): ShatterWindow | null {
        const lone = (branch: Node | null) => (branch?.is_leaf() && !branch.inner.tabbed ? branch.inner.active : null);
        const left = lone(this.left);
        const right = lone(this.right);
        if (!left || !right) return null;
        return left === window ? right : right === window ? left : null;
    }

    /** If this fork has a horizontal orientation */
    is_horizontal(): boolean {
        return this.orientation == Orientation.HORIZONTAL;
    }

    length(): number {
        return this.is_horizontal() ? this.area.width : this.area.height;
    }

    /** Replaces the association of a window in a fork with another */
    replace_window(a: ShatterWindow, b: ShatterWindow): (() => void) | null {
        const branch = this.left.has(a) ? this.left : this.right?.has(a) ? this.right : null;
        if (!branch?.is_leaf()) return null;

        const leaf = branch.inner;
        return () => leaf.replace(a, b);
    }

    /** Sets a new area for this fork */
    set_area(area: Mtk.Rectangle): Mtk.Rectangle {
        this.area = area;
        return this.area;
    }

    /** Sets the ratio of this fork
     *
     * Ensures that the ratio is never smaller or larger than the constraints.
     */
    set_ratio(left_length: number): Fork {
        const fork_len = this.is_horizontal() ? this.area.width : this.area.height;
        const clamped = Math.round(Math.max(256, Math.min(fork_len - 256, left_length)));
        this.prev_length_left = clamped;
        this.length_left = clamped;
        return this;
    }

    /** Splits the area between the branches and moves their windows into it */
    lay_out(layout: Layout, area: Mtk.Rectangle) {
        let ratio = null;

        const manually_moved = layout.manually_moved();

        if (!this.is_root) {
            if (this.orientation_changed) {
                this.orientation_changed = false;
                ratio = this.length_left / this.depth();
            } else {
                ratio = this.length_left / this.length();
            }

            this.area = this.set_area(area.copy());
        } else if (this.orientation_changed) {
            this.orientation_changed = false;
            ratio = this.length_left / this.depth();
        }

        if (ratio != null) {
            this.length_left = Math.round(ratio * this.length());
            if (manually_moved) this.prev_ratio = ratio;
        } else if (manually_moved) {
            this.prev_ratio = this.length_left / this.length();
        }

        if (this.right) {
            const [l, p, startpos] = this.is_horizontal() ? [WIDTH, XPOS, this.area.x] : [HEIGHT, YPOS, this.area.y];

            const region = this.area.copy();

            const half = this.area[l] / 2;

            let length;
            if (this.length_left > half - 32 && this.length_left < half + 32) {
                length = half;
            } else {
                const diff = (startpos + this.length_left) % 32;
                length = this.length_left - diff + (diff > 16 ? 32 : 0);
                if (length == 0) length = 32;
            }

            const gap = layout.gap_inner_half;
            const left_size = minimum_size(layout, this.left);
            const left_min = left_size[this.is_horizontal() ? 0 : 1];
            const right_size = minimum_size(layout, this.right);
            const right_min = right_size[this.is_horizontal() ? 0 : 1];
            const lower_bound = left_min + gap;
            const upper_bound = this.area[l] - right_min - gap;
            if (lower_bound <= upper_bound) {
                if (length < lower_bound) {
                    this.length_left = length = lower_bound;
                } else if (length > upper_bound) {
                    this.length_left = length = upper_bound;
                }
            }

            region[l] = Math.trunc(length - layout.gap_inner_half);

            this.left.lay_out(layout, region);

            region[p] = Math.trunc(region[p] + length + layout.gap_inner_half);
            region[l] = Math.trunc(this.area[l] - length - layout.gap_inner_half);

            this.right.lay_out(layout, region);
        } else {
            this.left.lay_out(layout, this.area);
        }
    }

    rebalance_orientation() {
        this.set_orientation(this.area.height > this.area.width ? Orientation.VERTICAL : Orientation.HORIZONTAL);
    }

    set_orientation(o: Orientation) {
        if (o !== this.orientation) {
            this.orientation = o;
            this.orientation_changed = true;
        }
    }

    /** Swaps the left branch with the right branch, if there is a right branch */
    swap_branches() {
        if (this.right) {
            const temp = this.left;
            this.left = this.right;
            this.right = temp;
        }
    }

    /** Toggles the orientation of this fork */
    toggle_orientation() {
        this.orientation = this.orientation === Orientation.HORIZONTAL ? Orientation.VERTICAL : Orientation.HORIZONTAL;

        this.orientation_changed = true;
        if (this.n_toggled === 1) {
            if (this.right) {
                const tmp = this.right;
                this.right = this.left;
                this.left = tmp;
            }
            this.n_toggled = 0;
        } else {
            this.n_toggled += 1;
        }
    }
}

function minimum_size(layout: Layout, branch: Node): [number, number] {
    switch (branch.inner.kind) {
        case NodeKind.LEAF:
            if (!branch.inner.tabbed) return branch.inner.windows[0]!.minimum_size();
            return stack_minimum_size(layout, branch.inner.windows);
        case NodeKind.FORK:
            return fork_minimum_size(layout, branch.inner.fork);
    }
}

/** Gets the stack's minimum size based on its windows and the tab bar. */
function stack_minimum_size(layout: Layout, windows: ReadonlyArray<ShatterWindow>): [number, number] {
    let width = 0;
    let height = 0;
    for (const window of windows) {
        const [window_width, window_height] = window.minimum_size();
        width = Math.max(width, window_width);
        height = Math.max(height, window_height);
    }
    return [width, height + layout.tab_height()];
}

/** Gets the fork's minimum size based on its left and right nodes. */
function fork_minimum_size(layout: Layout, fork: Fork): [number, number] {
    const [left_width, left_height] = minimum_size(layout, fork.left);
    if (!fork.right) return [left_width, left_height];

    const [right_width, right_height] = minimum_size(layout, fork.right);
    if (fork.is_horizontal()) {
        return [left_width + right_width + layout.gap_inner, Math.max(left_height, right_height)];
    } else {
        return [Math.max(left_width, right_width), left_height + right_height + layout.gap_inner];
    }
}
