import Mtk from 'gi://Mtk';

import type { LayoutSizes } from './layout_sizes.js';
import type { ShatterWindow } from './shatter_window.js';

import * as arena from './arena.js';
import * as Fork from './fork.js';
import * as geom from './geom.js';
import { workspaceID } from './ids.js';
import * as movement from './movement.js';
import * as Node from './node.js';
import { Orientation } from './orientation.js';
import { Tree, type WorkspaceList } from './tree.js';

const { Arena } = arena;
const { Movement } = movement;

const { DOWN, UP, LEFT, RIGHT } = Movement;

export interface MoveByCursor {
    orientation: Orientation;
    swap: boolean;
}

interface MoveByKeyboard {
    src: Mtk.Rectangle;
}

interface MoveByAuto {
    auto: 0;
}

export type MoveBy = MoveByCursor | MoveByKeyboard | MoveByAuto;

/** A request to move a window into a new location. */
interface Request {
    parent: Fork.Fork;
    rect: Mtk.Rectangle;
}

export type ForestJson = {
    trees: Array<[Fork.ForkJson, MonitorWorkspaceID, on_primary_display: boolean]>;
    requested: Array<[WindowId, { parent: number; rect: geom.MtkRectangleJson }]>;
};

/** A collection of forks separated into trees
 *
 * Each display on each workspace has their own unique tree. A tree is a
 * collection of starting from an uppermost fork, and branching into
 * deeply-nested sub-forks.
 *
 * Each fork represents two nodes and an orientation, whereby a node may either
 * be a window or another fork. As windows are attached to other windows,
 * forks will be dynamically removed and created to accomodate the new
 * arrangement.
 */
export interface TabBar {
    activate(window: WindowId): void;
    destroy(): void;
}

export interface WindowStates {
    has_focus(window: WindowId): boolean;
}

export type LayoutSource = Omit<Node.Layout, 'place' | 'restack'>;

export class Forest<B extends TabBar = TabBar> {
    constructor(
        private readonly workspaces: WorkspaceList,
        private readonly sizes: LayoutSizes,
        private readonly windows: WindowStates,
        private readonly warn: (message: string) => void,
    ) {}

    private readonly _trees = new Set<Tree>();

    /** Stores window positions that have been requested. */
    requested: Map<WindowId, Request> = new Map();

    /** Stores stacks which must have their containers redrawn */
    stack_updates: Array<[Node.NodeLeaf, Fork.Fork]> = [];

    forks: Set<Fork.Fork> = new Set();

    stacks: arena.Arena<B> = new Arena();

    toJson(): ForestJson {
        return {
            trees: [...this.trees].map(tree => [
                tree.root.toJson(),
                [tree.monitor, workspaceID(tree.index())],
                tree.on_primary_display,
            ]),
            requested: Array.from(this.requested).map(([window, { parent, rect }]) => [
                window,
                { parent: parent.id, rect: geom.rectToJson(rect) },
            ]),
        };
    }

    /**
     * Revives saved trees into this empty forest. Fills `revived` with each
     * revived fork by the id it was saved with, and returns the tabbed leaves
     * by their stack's slot.
     */
    revive(
        json: ForestJson,
        window_of: (id: WindowId) => ShatterWindow | null,
        revived: Map<number, Fork.Fork>,
    ): Map<number, Node.NodeLeaf> {
        const stacks = new Map<number, Node.NodeLeaf>();

        // Windows closed while the extension was off are left out, and a fork that
        // loses a branch to them gives way to its other branch
        const revive = (json: Node.NodeJson, tree: Tree): Node.Node | null => {
            if (json.kind === Node.NodeKind.FORK) return revive_fork(json.fork, tree, false);
            const leaf = Node.Node.fromJson(json, window_of);
            if (leaf && leaf.inner.idx !== null) stacks.set(leaf.inner.idx, leaf.inner);
            return leaf;
        };

        const revive_fork = (json: Fork.ForkJson, tree: Tree, root: boolean): Node.Node | null => {
            const left = revive(json.left, tree);
            const right = json.right ? revive(json.right, tree) : null;
            const rest = left ?? right;
            const whole = left !== null && right !== null;
            if (!rest || (!whole && !root)) return rest;

            // A root that keeps only a fork takes that fork's branches, as detaching does
            let branches: [Node.Node, Node.Node | null] = whole ? [rest, right] : [rest, null];
            if (!whole && rest.inner.kind === Node.NodeKind.FORK) {
                const child = rest.inner.fork;
                branches = [child.left, child.right];
                const saved = left ? json.left : json.right;
                this.forks.delete(child);
                if (saved?.kind === Node.NodeKind.FORK) revived.delete(saved.fork.id);
            }

            const fork = Fork.Fork.fromJson(json, ...branches, tree);
            this.forks.add(fork);
            revived.set(json.id, fork);
            return Node.Node.fork(fork);
        };

        const open = (json: Node.NodeJson): boolean =>
            json.kind === Node.NodeKind.FORK
                ? open(json.fork.left) || (json.fork.right !== undefined && open(json.fork.right))
                : json.ids.some(id => window_of(id) !== null);

        for (const [saved, [monitor, workspace], on_primary] of json.trees) {
            if (!open({ kind: Node.NodeKind.FORK, fork: saved })) continue;
            const place = this.workspaces.at(workspace) ?? this.workspaces.active();
            const tree = new Tree(monitor, place, on_primary, this.workspaces, tree => {
                const root = revive_fork(saved, tree, true);
                if (root?.inner.kind !== Node.NodeKind.FORK)
                    throw new Error('a saved tree with open windows lost its root');
                return root.inner.fork;
            });
            this._trees.add(tree);
        }

        this.requested = new Map();
        for (const [window, { parent, rect }] of json.requested) {
            const fork = revived.get(parent);
            if (fork) this.requested.set(window, { parent: fork, rect: geom.rectFromJson(rect) });
        }

        return stacks;
    }

    view_of(leaf: Node.NodeLeaf): B | null {
        return leaf.idx === null ? null : this.stacks.get(leaf.idx);
    }

    attach_fork(fork: Fork.Fork, window: ShatterWindow, is_left: boolean) {
        const node = Node.Node.window(window);

        if (is_left) {
            if (fork.right) {
                fork.right = Node.Node.fork(
                    this.create_fork(fork.left, fork.right, fork.area_of_right(this.sizes), fork.tree),
                );
            } else {
                fork.right = fork.left;
            }

            fork.left = node;
        } else {
            if (fork.right) {
                fork.left = Node.Node.fork(
                    this.create_fork(fork.left, fork.right, fork.area_of_left(this.sizes), fork.tree),
                );
            }

            fork.right = node;
        }
    }

    attach_stack(
        tabs: Node.TabBars | null,
        stack: Node.NodeLeaf,
        fork: Fork.Fork,
        window: ShatterWindow,
        stack_from_left: boolean,
    ): Fork.Fork | null {
        const container = this.view_of(stack);
        if (!container) {
            this.warn('attempted to attach to stack that does not exist');
            return null;
        }

        stack.insert(tabs, window, stack_from_left);
        if (this.windows.has_focus(window.id)) container.activate(window.id);

        return fork;
    }

    /** Attaches a `new` window to the fork which `onto` is attached to. */
    attach_window(
        tabs: Node.TabBars | null,
        onto: ShatterWindow,
        new_window: ShatterWindow,
        place_by: MoveBy,
        stack_from_left: boolean,
    ): Fork.Fork | null {
        const onto_id = onto.id;
        /** Place a window in a fork based on where the window was originally located */
        function place_by_keyboard(fork: Fork.Fork, src: Mtk.Rectangle, left: Mtk.Rectangle, right: Mtk.Rectangle) {
            const from: [number, number] = [src.x + src.width / 2, src.y + src.height / 2];

            const lside = geom.shortest_side(from, left);
            const rside = geom.shortest_side(from, right);

            if (lside < rside) fork.swap_branches();
        }

        /** By default, new attachments are positioned on the left of a branch */
        function place(place_by: MoveBy, fork: Fork.Fork, left: Mtk.Rectangle, right: Mtk.Rectangle) {
            if ('swap' in place_by) {
                const { orientation, swap } = place_by;
                fork.set_orientation(orientation);
                if (swap) fork.swap_branches();
            } else if ('src' in place_by) {
                place_by_keyboard(fork, place_by.src, left, right);
            }
        }

        /** Fetch two rectangles representing the inner left and right halves of a fork
         *
         * In the case of a vertical fork, the left and right halves are the top and bottom
         */
        function area_of_halves(fork: Fork.Fork): [Mtk.Rectangle, Mtk.Rectangle] {
            const { x, y, width, height } = fork.area;

            return fork.is_horizontal()
                ? [
                      new Mtk.Rectangle({ y, height, width: width / 2, x: x }),
                      new Mtk.Rectangle({ y, height, width: width / 2, x: x + width / 2 }),
                  ]
                : [
                      new Mtk.Rectangle({ x, width, height: height / 2, y: y }),
                      new Mtk.Rectangle({ x, width, height: height / 2, y: y + height / 2 }),
                  ];
        }

        /** Create a fork and place this new fork on the left branch */
        const fork_and_place_on_left = (fork: Fork.Fork): Fork.Fork | null => {
            const area = fork.area_of_left(this.sizes);

            const new_fork = this.create_fork(fork.left, right_node, area, fork.tree);

            fork.left = Node.Node.fork(new_fork);

            const [left, right] = area_of_halves(new_fork);
            place(place_by, new_fork, left, right);

            return fork;
        };

        /** Create a new fork and place this new fork on the right branch */
        const fork_and_place_on_right = (fork: Fork.Fork, right_branch: Node.Node): Fork.Fork | null => {
            const area = fork.area_of_right(this.sizes);
            const new_fork = this.create_fork(right_branch, right_node, area, fork.tree);

            fork.right = Node.Node.fork(new_fork);

            const [left, right] = area_of_halves(new_fork);
            place(place_by, new_fork, left, right);

            return fork;
        };

        const right_node = Node.Node.window(new_window);

        const fork = onto.leaf?.parent;
        if (!fork) return null;

        if (fork.left.is_window(onto_id)) {
            if (fork.right) {
                return fork_and_place_on_left(fork);
            } else {
                fork.right = right_node;
                fork.set_ratio(fork.length() / 2);

                if ('src' in place_by) {
                    const [left, right] = area_of_halves(fork);
                    place_by_keyboard(fork, place_by.src, left, right);
                }

                return fork;
            }
        } else if (fork.left.is_in_stack(onto_id)) {
            const stack = fork.left.inner;
            return this.attach_stack(tabs, stack, fork, new_window, stack_from_left);
        } else if (fork.right) {
            if (fork.right.is_window(onto_id)) {
                return fork_and_place_on_right(fork, fork.right);
            } else if (fork.right.is_in_stack(onto_id)) {
                const stack = fork.right.inner;
                return this.attach_stack(tabs, stack, fork, new_window, stack_from_left);
            }
        }

        return null;
    }

    create_fork(left: Node.Node, right: Node.Node | null, area: Mtk.Rectangle, tree: Tree): Fork.Fork {
        const orientation = area.width > area.height ? Orientation.HORIZONTAL : Orientation.VERTICAL;
        const fork = new Fork.Fork(left, right, area, tree, orientation);
        this.forks.add(fork);
        return fork;
    }

    /** Moves every tree `change` pixels in from each edge, except smart-gapped ones */
    move_in(change: number) {
        for (const { root: fork } of this.trees) {
            if (fork.smart_gapped) continue;

            fork.area.x += change;
            fork.area.y += change;
            fork.area.width -= change * 2;
            fork.area.height -= change * 2;
        }
    }

    /** The trees that hold a single window, with their monitors */
    *lone_trees(): Generator<[Fork.Fork, MonitorID], void> {
        for (const { root: fork } of this.trees) {
            if (fork.right === null) yield [fork, fork.monitor];
        }
    }

    add_tree(window: ShatterWindow, area: Mtk.Rectangle, id: MonitorWorkspaceID, on_primary: boolean): Tree {
        const workspace = this.workspaces.at(id[1]) ?? this.workspaces.active();
        const tree = new Tree(id[0], workspace, on_primary, this.workspaces, tree =>
            this.create_fork(Node.Node.window(window), null, area, tree),
        );
        this._trees.add(tree);

        return tree;
    }

    delete_fork(fork: Fork.Fork) {
        if (!this.forks.delete(fork)) return;

        fork.detached = true;
        fork.leave();
        if (fork.is_root) this._trees.delete(fork.tree);
    }

    /** Detaches a window from its fork, re-arranging the fork's tree as necessary */
    detach(tabs: Node.TabBars | null, fork: Fork.Fork, window: WindowId): Fork.Fork | null {
        if (fork.detached) return null;

        // The fork which has been modified, and requires rebalancing
        let reflow_fork: Fork.Fork | null = null,
            // Stack detachments, however, need not rebalance the fork
            stack_detach = false;

        const parent = fork.parent;
        const on_left = fork.left.has(window);
        const branch = on_left ? fork.left : fork.right?.has(window) ? fork.right : null;

        if (branch?.is_leaf() && branch.inner.windows.length > 1) {
            reflow_fork = fork;
            stack_detach = true;
            branch.inner.remove(tabs, window);
        } else if (branch?.is_leaf()) {
            if (branch.inner.idx !== null) this.stacks.remove(branch.inner.idx)?.destroy();

            if (on_left) {
                if (parent && fork.right) {
                    reflow_fork = this.reassign_child_to_parent(fork, parent, fork.right);
                    if (!reflow_fork) return null;
                } else if (fork.right) {
                    reflow_fork = fork;
                    switch (fork.right.inner.kind) {
                        case Node.NodeKind.FORK:
                            this.reassign_children_to_parent(fork, fork.right.inner.fork);
                            break;
                        case Node.NodeKind.LEAF:
                            const detached = fork.right;
                            fork.left = detached;
                            fork.right = null;
                    }
                } else {
                    this.delete_fork(fork);
                }
            } else if (parent) {
                reflow_fork = this.reassign_child_to_parent(fork, parent, fork.left);
                if (!reflow_fork) return null;
            } else {
                reflow_fork = fork;

                switch (fork.left.inner.kind) {
                    case Node.NodeKind.FORK:
                        this.reassign_children_to_parent(fork, fork.left.inner.fork);
                        break;
                    case Node.NodeKind.LEAF:
                        fork.right = null;
                        break;
                }
            }
        }

        if (reflow_fork && !stack_detach) {
            reflow_fork.rebalance_orientation();
        }

        return reflow_fork;
    }

    get trees(): ReadonlySet<Tree> {
        return this._trees;
    }

    find_tree([src_mon, src_work]: MonitorWorkspaceID): Tree | null {
        for (const tree of this.trees) {
            if (tree.monitor == src_mon && tree.is_on(src_work)) return tree;
        }

        return null;
    }

    /** Grows a sibling a fork. */
    private grow_sibling(
        layout: Node.Layout,
        fork_c: Fork.Fork,
        is_left: boolean,
        movement: movement.Movement,
        crect: Mtk.Rectangle,
    ) {
        const resize_fork = () => this.resize_fork_(layout, fork_c, crect, movement, false);

        if (fork_c.is_horizontal()) {
            if ((movement & (DOWN | UP)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & RIGHT) != 0) {
                    this.readjust_fork_ratio_by_left(layout, crect.width, fork_c);
                } else {
                    resize_fork();
                }
            } else if ((movement & RIGHT) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(layout, crect.width, fork_c, fork_c.area.width);
            }
        } else {
            if ((movement & (LEFT | RIGHT)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & DOWN) != 0) {
                    this.readjust_fork_ratio_by_left(layout, crect.height, fork_c);
                } else {
                    resize_fork();
                }
            } else if ((movement & DOWN) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(layout, crect.height, fork_c, fork_c.area.height);
            }
        }
    }

    *iter(start: Fork.Fork) {
        let fork: Fork.Fork | undefined = start.detached ? undefined : start;
        const forks = Array.from<Fork.Fork>({ length: 2 });

        while (fork) {
            {
                if (fork.left.inner.kind === Node.NodeKind.FORK) {
                    const child = fork.left.inner.fork;
                    if (!child.detached) forks.push(child);
                }
                yield fork.left;
            }

            if (fork.right) {
                if (fork.right.inner.kind === Node.NodeKind.FORK) {
                    const child = fork.right.inner.fork;
                    if (!child.detached) forks.push(child);
                }
                yield fork.right;
            }

            fork = forks.pop()!;
        }
    }

    /** Resize a window from a given fork based on a supplied movement. */
    resize(
        layout: Node.Layout,
        fork_c: Fork.Fork,
        window_id: WindowId,
        movement: movement.Movement,
        crect: Mtk.Rectangle,
    ) {
        const is_left = fork_c.left.has(window_id);
        if ((movement & Movement.SHRINK) != 0) {
            this.shrink_sibling(layout, fork_c, is_left, movement, crect);
        } else {
            this.grow_sibling(layout, fork_c, is_left, movement, crect);
        }
    }

    layout(source: LayoutSource): Node.Layout {
        return {
            gap_inner: source.gap_inner,
            gap_inner_half: source.gap_inner_half,
            tab_height: () => source.tab_height(),
            manually_moved: () => source.manually_moved(),
            place: (window, parent, rect) => this.record(window, parent, rect),
            restack: (leaf, parent) => this.stack_updates.push([leaf, parent]),
        };
    }

    /** Records window movements which have been queued. */
    private record(window_id: WindowId, parent: Fork.Fork, rect: Mtk.Rectangle) {
        this.requested.set(window_id, {
            parent: parent,
            rect: rect,
        });
    }

    /**
     * Reassigns the child of a fork to the parent
     */
    private reassign_child_to_parent(child: Fork.Fork, parent: Fork.Fork, branch: Node.Node): Fork.Fork | null {
        if (parent.detached) return null;

        if (parent.left.is_fork(child)) {
            parent.left = branch;
        } else {
            parent.right = branch;
        }

        this.delete_fork(child);

        return parent;
    }

    reassign_to_parent(child: Fork.Fork, reassign: Node.Node) {
        const p_fork = child.parent;
        if (p_fork) {
            if (p_fork.left.is_fork(child)) {
                p_fork.left = reassign;
            } else {
                p_fork.right = reassign;
            }

            this.delete_fork(child);
        }
    }

    private reassign_children_to_parent(p_fork: Fork.Fork, c_fork: Fork.Fork) {
        if (c_fork.detached) {
            this.warn(`Fork(${c_fork.id}) does not exist`);
            return;
        }

        p_fork.left = c_fork.left;
        p_fork.right = c_fork.right;

        this.delete_fork(c_fork);
    }

    /** Readjusts the division of space between the left and right siblings of a fork */
    private readjust_fork_ratio_by_left(layout: Node.Layout, left_length: number, fork: Fork.Fork) {
        fork.set_ratio(left_length).measure(layout, fork.area);
    }

    /** Readjusts the division of space between the left and right siblings of a fork
     *
     * Determines the size of the left sibling based on the new length of the right sibling
     */
    private readjust_fork_ratio_by_right(
        layout: Node.Layout,
        right_length: number,
        fork: Fork.Fork,
        fork_length: number,
    ) {
        this.readjust_fork_ratio_by_left(layout, fork_length - right_length, fork);
    }

    /** Resizes a fork in the direction that a movement requests */
    private resize_fork_(
        layout: Node.Layout,
        child_fork: Fork.Fork,
        crect: Mtk.Rectangle,
        mov: movement.Movement,
        shrunk: boolean,
    ) {
        let child = child_fork;
        let parent = child.parent;

        if (!parent) {
            child.measure(layout, child.area);
            return;
        }

        if (child_fork.detached) return;
        const src_node = child_fork;

        let is_left: boolean = child.left.is_fork(child_fork),
            length: number;

        while (parent !== null) {
            child = parent;
            is_left = child.left.is_fork(child_fork);

            if (child.area.contains_rect(crect)) {
                if ((mov & UP) !== 0) {
                    if (shrunk) {
                        if (child.area.y + child.area.height > src_node.area.y + src_node.area.height) {
                            break;
                        }
                    } else if (!child.is_horizontal() || !is_left) {
                        break;
                    }
                } else if ((mov & DOWN) !== 0) {
                    if (shrunk) {
                        if (child.area.y < src_node.area.y) {
                            break;
                        }
                    } else if (child.is_horizontal() || is_left) {
                        break;
                    }
                } else if ((mov & LEFT) !== 0) {
                    if (shrunk) {
                        if (child.area.x + child.area.width > src_node.area.x + src_node.area.width) {
                            break;
                        }
                    } else if (!child.is_horizontal() || !is_left) {
                        break;
                    }
                } else if ((mov & RIGHT) !== 0) {
                    if (shrunk) {
                        if (child.area.x < src_node.area.x) {
                            break;
                        }
                    } else if (!child.is_horizontal() || is_left) {
                        break;
                    }
                }
            }

            child_fork = child;
            parent = child.parent;
        }

        if (child.is_horizontal()) {
            length = is_left ? crect.x + crect.width - child.area.x : crect.x - child.area.x;
        } else {
            length = is_left ? crect.y + crect.height - child.area.y : child.area.height - crect.height;
        }

        child.set_ratio(length);

        child.measure(layout, child.area);
    }

    /** Shrinks the sibling of a fork, possibly shrinking the fork itself */
    private shrink_sibling(
        layout: Node.Layout,
        fork_c: Fork.Fork,
        is_left: boolean,
        movement: movement.Movement,
        crect: Mtk.Rectangle,
    ) {
        const resize_fork = () => this.resize_fork_(layout, fork_c, crect, movement, true);
        if (fork_c.is_horizontal()) {
            if ((movement & (DOWN | UP)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & LEFT) != 0) {
                    this.readjust_fork_ratio_by_left(layout, crect.width, fork_c);
                } else {
                    resize_fork();
                }
            } else if ((movement & LEFT) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(layout, crect.width, fork_c, fork_c.area.width);
            }
        } else {
            if ((movement & (LEFT | RIGHT)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & UP) != 0) {
                    this.readjust_fork_ratio_by_left(layout, crect.height, fork_c);
                } else {
                    resize_fork();
                }
            } else if ((movement & UP) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(layout, crect.height, fork_c, fork_c.area.height);
            }
        }
    }
}
