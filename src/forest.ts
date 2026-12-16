import Mtk from 'gi://Mtk';

import type { Leaf } from './core/leaf.js';
import type { ShatterWindow } from './core/shatter_window.js';
import type { WorkspaceList } from './core/workspace_list.js';
import type { Ext } from './extension.js';
import type { GShatterWindow } from './gnome/g_shatter_window.js';

import * as arena from './arena.js';
import { Fork, type ForkJson } from './core/fork.js';
import * as geom from './core/geom.js';
import * as movement from './core/movement.js';
import * as Node from './core/node.js';
import { Orientation } from './core/orientation.js';
import { Tree } from './core/tree.js';
import { Log } from './log.js';
import { StackTabBar } from './stack_tab_bar.js';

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

export type ForestJson = {
    trees: Array<[ForkJson, MonitorWorkspaceID]>;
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
export class Forest {
    constructor(private readonly workspaces: WorkspaceList) {}

    private readonly _trees = new Set<Tree>();

    stacks: arena.Arena<StackTabBar> = new Arena();

    toJson(): ForestJson {
        return {
            trees: [...this.trees].map(tree => [tree.root.toJson(), [tree.monitor, tree.index()]]),
        };
    }

    /**
     * Revives saved trees into this new forest, with a tab bar from `make_tab_bar`
     * for each stack. Fills `revived` with each revived fork by the id it was saved with.
     */
    revive(
        json: ForestJson,
        make_tab_bar: (leaf: Leaf) => StackTabBar,
        window_of: (id: WindowID) => ShatterWindow | null,
        on_primary: (monitor: MonitorID) => boolean,
        revived: Map<number, Fork>,
    ) {
        const stacks = new Map<number, Leaf>();

        // Windows closed while the extension was off are left out, and a fork that
        // loses a branch to them gives way to its other branch
        const revive_node = (json: Node.NodeJson, tree: Tree): Node.Node | null => {
            if (json.kind === Node.NodeKind.FORK) return revive_fork(json.fork, tree, false);
            const leaf = Node.Node.fromJson(json, window_of);
            if (leaf && leaf.inner.idx !== null) stacks.set(leaf.inner.idx, leaf.inner);
            return leaf;
        };

        const revive_fork = (json: ForkJson, tree: Tree, root: boolean): Node.Node | null => {
            let left = revive_node(json.left, tree);
            let right = json.right ? revive_node(json.right, tree) : null;
            const kept = left ? json.left : json.right;
            if (right && !left) {
                // Swap so that left is not null
                left = right;
                right = null;
            }

            if (!left || (!right && !root)) return left ?? right;

            // A root that keeps only a fork takes that fork's branches, as detaching does
            if (!right && left.inner.kind === Node.NodeKind.FORK) {
                const child = left.inner.fork;
                left = child.left;
                right = child.right;
                if (kept?.kind === Node.NodeKind.FORK) revived.delete(kept.fork.id);
            }

            const fork = Fork.fromJson(json, left, right, tree);
            revived.set(json.id, fork);
            return Node.Node.fork(fork);
        };

        const open = (json: Node.NodeJson): boolean =>
            json.kind === Node.NodeKind.FORK
                ? open(json.fork.left) || (json.fork.right !== undefined && open(json.fork.right))
                : json.ids.some(id => window_of(id) !== null);

        for (const [saved, [monitor, workspace]] of json.trees) {
            if (!open({ kind: Node.NodeKind.FORK, fork: saved })) continue;
            const place = this.workspaces.at(workspace) ?? this.workspaces.active();
            const tree = new Tree(monitor, place, on_primary(monitor), this.workspaces, tree => {
                const root = revive_fork(saved, tree, true);
                if (root?.inner.kind !== Node.NodeKind.FORK)
                    throw new Error('a saved tree with open windows lost its root');
                return root.inner.fork;
            });
            this._trees.add(tree);
        }

        // Each stack keeps its slot, which minimized windows remember it by
        const slots: Array<StackTabBar | null> = [];
        for (const [idx, leaf] of stacks) {
            leaf.create_tab_bar(leaf => (slots[idx] = make_tab_bar(leaf)));
            leaf.tab_bar?.redraw();
        }
        this.stacks = Arena.fromJson(slots);
    }

    view_of(leaf: Leaf): StackTabBar | null {
        return leaf.idx === null ? null : this.stacks.get(leaf.idx);
    }

    /** Lays out the tree from the given fork in the given area */
    tile(ext: Ext, fork: Fork, area: Mtk.Rectangle) {
        fork.lay_out(ext.gnome_layout.layout(), area);
    }

    attach_fork(ext: Ext, fork: Fork, window: GShatterWindow, is_left: boolean) {
        const node = Node.Node.window(window);

        if (is_left) {
            if (fork.right) {
                fork.right = Node.Node.fork(
                    this.create_fork(fork.left, fork.right, fork.area_of_right(ext.sizes), fork.tree),
                );
            } else {
                fork.right = fork.left;
            }

            fork.left = node;
        } else {
            if (fork.right) {
                fork.left = Node.Node.fork(
                    this.create_fork(fork.left, fork.right, fork.area_of_left(ext.sizes), fork.tree),
                );
            }

            fork.right = node;
        }
    }

    attach_stack(ext: Ext, stack: Leaf, fork: Fork, new_id: WindowID, stack_from_left: boolean): Fork | null {
        if (stack.tab_bar) {
            const window = ext.windows.get(new_id);
            if (window) {
                stack.insert(window, stack_from_left);

                if (window.meta.has_focus()) {
                    stack.activate(new_id);
                }

                return fork;
            } else {
                Log.warn('attempted to attach window to stack that does not exist');
            }
        } else {
            Log.warn('attempted to attach to stack that does not exist');
        }

        return null;
    }

    /** Attaches a `new` window to the fork which `onto` is attached to. */
    attach_window(
        ext: Ext,
        onto: GShatterWindow,
        new_window: GShatterWindow,
        place_by: MoveBy,
        stack_from_left: boolean,
    ): Fork | null {
        const new_id = new_window.id;
        /** Place a window in a fork based on where the window was originally located */
        function place_by_keyboard(fork: Fork, src: Mtk.Rectangle, left: Mtk.Rectangle, right: Mtk.Rectangle) {
            const from: [number, number] = [src.x + src.width / 2, src.y + src.height / 2];

            const lside = geom.shortest_side(from, left);
            const rside = geom.shortest_side(from, right);

            if (lside < rside) fork.swap_branches();
        }

        /** By default, new attachments are positioned on the left of a branch */
        function place(place_by: MoveBy, fork: Fork, left: Mtk.Rectangle, right: Mtk.Rectangle) {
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
        function area_of_halves(fork: Fork): [Mtk.Rectangle, Mtk.Rectangle] {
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
        const fork_and_place_on_left = (fork: Fork): Fork | null => {
            const area = fork.area_of_left(ext.sizes);

            const new_fork = this.create_fork(fork.left, right_node, area, fork.tree);

            fork.left = Node.Node.fork(new_fork);

            const [left, right] = area_of_halves(new_fork);
            place(place_by, new_fork, left, right);

            return fork;
        };

        /** Create a new fork and place this new fork on the right branch */
        const fork_and_place_on_right = (fork: Fork, right_branch: Node.Node): Fork | null => {
            const area = fork.area_of_right(ext.sizes);
            const new_fork = this.create_fork(right_branch, right_node, area, fork.tree);

            fork.right = Node.Node.fork(new_fork);

            const [left, right] = area_of_halves(new_fork);
            place(place_by, new_fork, left, right);

            return fork;
        };

        const right_node = Node.Node.window(new_window);

        const leaf = onto.leaf;
        const fork = leaf?.parent;
        if (!leaf || !fork) return null;

        if (leaf.tabbed) {
            return this.attach_stack(ext, leaf, fork, new_id, stack_from_left);
        } else if (fork.left.inner === leaf) {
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
        } else if (fork.right) {
            return fork_and_place_on_right(fork, fork.right);
        }

        return null;
    }

    create_fork(left: Node.Node, right: Node.Node | null, area: Mtk.Rectangle, tree: Tree): Fork {
        const orientation = area.width > area.height ? Orientation.HORIZONTAL : Orientation.VERTICAL;
        return new Fork(left, right, area, tree, orientation);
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
    *lone_trees(): Generator<[Fork, MonitorID], void> {
        for (const { root: fork } of this.trees) {
            if (fork.right === null) yield [fork, fork.monitor];
        }
    }

    add_tree(window: GShatterWindow, area: Mtk.Rectangle, id: MonitorWorkspaceID): Tree {
        const manager = global.workspace_manager;
        const workspace = manager.get_workspace_by_index(id[1]) ?? manager.get_active_workspace();
        const on_primary = global.display.get_primary_monitor() === id[0];
        const tree = new Tree(id[0], workspace, on_primary, this.workspaces, tree =>
            this.create_fork(Node.Node.window(window), null, area, tree),
        );
        this._trees.add(tree);

        return tree;
    }

    delete_fork(fork: Fork) {
        fork.destroy();
        if (fork.is_root) this._trees.delete(fork.tree);
    }

    /** Detaches a window from its fork, re-arranging the fork's tree as necessary */
    detach(fork: Fork, window: WindowID): Fork | null {
        // The fork which has been modified, and requires rebalancing
        let reflow_fork: Fork | null = null,
            // Stack detachments, however, need not rebalance the fork
            stack_detach = false;

        const parent = fork.parent;
        const on_left = fork.left.has(window);
        const branch = on_left ? fork.left : fork.right?.has(window) ? fork.right : null;

        if (branch?.is_leaf() && branch.inner.windows.length > 1) {
            reflow_fork = fork;
            stack_detach = true;
            branch.inner.remove(window);
        } else if (branch?.is_leaf()) {
            if (branch.inner.idx !== null) this.stacks.remove(branch.inner.idx);
            branch.inner.destroy_tab_bar();

            if (on_left) {
                if (parent && fork.right) {
                    reflow_fork = this.reassign_child_to_parent(fork, parent, fork.right);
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

    forks(): Fork[] {
        const forks: Fork[] = [];
        for (const { root } of this._trees) {
            forks.push(root);
            for (const node of this.iter(root)) {
                if (node.inner.kind === Node.NodeKind.FORK) forks.push(node.inner.fork);
            }
        }
        return forks;
    }

    find_tree([src_mon, src_work]: MonitorWorkspaceID): Tree | null {
        for (const tree of this.trees) {
            if (tree.monitor == src_mon && tree.is_on(src_work)) return tree;
        }

        return null;
    }

    /** Grows a sibling a fork. */
    private grow_sibling(ext: Ext, fork: Fork, is_left: boolean, movement: movement.Movement, crect: Mtk.Rectangle) {
        const resize_fork = () => this.resize_fork_(ext, fork, crect, movement, false);

        if (fork.is_horizontal()) {
            if ((movement & (DOWN | UP)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & RIGHT) != 0) {
                    this.readjust_fork_ratio_by_left(ext, crect.width, fork);
                } else {
                    resize_fork();
                }
            } else if ((movement & RIGHT) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(ext, crect.width, fork, fork.area.width);
            }
        } else {
            if ((movement & (LEFT | RIGHT)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & DOWN) != 0) {
                    this.readjust_fork_ratio_by_left(ext, crect.height, fork);
                } else {
                    resize_fork();
                }
            } else if ((movement & DOWN) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(ext, crect.height, fork, fork.area.height);
            }
        }
    }

    *iter(start: Fork) {
        let fork: Fork | undefined = start;
        const forks = Array.from<Fork>({ length: 2 });

        while (fork) {
            {
                if (fork.left.inner.kind === Node.NodeKind.FORK) forks.push(fork.left.inner.fork);
                yield fork.left;
            }

            if (fork.right) {
                if (fork.right.inner.kind === Node.NodeKind.FORK) forks.push(fork.right.inner.fork);
                yield fork.right;
            }

            fork = forks.pop()!;
        }
    }

    /** Finds the largest tilable window on a monitor + workspace. */
    largest_window_on(ext: Ext, fork: Fork): GShatterWindow | null {
        let largest_window = null;
        let largest_size = 0;

        const window_compare = (window: GShatterWindow) => {
            if (window.is_tilable()) {
                const rect = window.frame();
                const size = rect.width * rect.height;
                if (size > largest_size) {
                    largest_size = size;
                    largest_window = window;
                }
            }
        };

        for (const node of this.iter(fork)) {
            if (!node.is_leaf()) continue;
            const window = ext.windows.get(node.inner.windows[0]!.id);
            if (window) window_compare(window);
        }

        return largest_window;
    }

    /** Resize a window from a given fork based on a supplied movement. */
    resize(ext: Ext, fork: Fork, window_id: WindowID, movement: movement.Movement, crect: Mtk.Rectangle) {
        const is_left = fork.left.has(window_id);
        if ((movement & Movement.SHRINK) != 0) {
            this.shrink_sibling(ext, fork, is_left, movement, crect);
        } else {
            this.grow_sibling(ext, fork, is_left, movement, crect);
        }
    }

    /**
     * Reassigns the child of a fork to the parent
     */
    private reassign_child_to_parent(child: Fork, parent: Fork, branch: Node.Node): Fork {
        if (parent.left.is_fork(child)) {
            parent.left = branch;
        } else {
            parent.right = branch;
        }

        this.delete_fork(child);

        return parent;
    }

    reassign_to_parent(child: Fork, reassign: Node.Node) {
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

    private reassign_children_to_parent(parent: Fork, child: Fork) {
        parent.left = child.left;
        parent.right = child.right;

        this.delete_fork(child);
    }

    /** Readjusts the division of space between the left and right siblings of a fork */
    private readjust_fork_ratio_by_left(ext: Ext, left_length: number, fork: Fork) {
        fork.set_ratio(left_length).lay_out(ext.gnome_layout.layout(), fork.area);
    }

    /** Readjusts the division of space between the left and right siblings of a fork
     *
     * Determines the size of the left sibling based on the new length of the right sibling
     */
    private readjust_fork_ratio_by_right(ext: Ext, right_length: number, fork: Fork, fork_length: number) {
        this.readjust_fork_ratio_by_left(ext, fork_length - right_length, fork);
    }

    /** Resizes a fork in the direction that a movement requests */
    private resize_fork_(ext: Ext, fork: Fork, crect: Mtk.Rectangle, mov: movement.Movement, shrunk: boolean) {
        let child = fork;
        let parent = child.parent;

        if (!parent) {
            child.lay_out(ext.gnome_layout.layout(), child.area);
            return;
        }

        let below = fork;

        let is_left: boolean = child.left.is_fork(below),
            length: number;

        while (parent !== null) {
            child = parent;
            is_left = child.left.is_fork(below);

            if (child.area.contains_rect(crect)) {
                if ((mov & UP) !== 0) {
                    if (shrunk) {
                        if (child.area.y + child.area.height > fork.area.y + fork.area.height) {
                            break;
                        }
                    } else if (!child.is_horizontal() || !is_left) {
                        break;
                    }
                } else if ((mov & DOWN) !== 0) {
                    if (shrunk) {
                        if (child.area.y < fork.area.y) {
                            break;
                        }
                    } else if (child.is_horizontal() || is_left) {
                        break;
                    }
                } else if ((mov & LEFT) !== 0) {
                    if (shrunk) {
                        if (child.area.x + child.area.width > fork.area.x + fork.area.width) {
                            break;
                        }
                    } else if (!child.is_horizontal() || !is_left) {
                        break;
                    }
                } else if ((mov & RIGHT) !== 0) {
                    if (shrunk) {
                        if (child.area.x < fork.area.x) {
                            break;
                        }
                    } else if (!child.is_horizontal() || is_left) {
                        break;
                    }
                }
            }

            below = child;
            parent = child.parent;
        }

        if (child.is_horizontal()) {
            length = is_left ? crect.x + crect.width - child.area.x : crect.x - child.area.x;
        } else {
            length = is_left ? crect.y + crect.height - child.area.y : child.area.height - crect.height;
        }

        child.set_ratio(length);

        child.lay_out(ext.gnome_layout.layout(), child.area);
    }

    /** Shrinks the sibling of a fork, possibly shrinking the fork itself */
    private shrink_sibling(ext: Ext, fork: Fork, is_left: boolean, movement: movement.Movement, crect: Mtk.Rectangle) {
        const resize_fork = () => this.resize_fork_(ext, fork, crect, movement, true);
        if (fork.is_horizontal()) {
            if ((movement & (DOWN | UP)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & LEFT) != 0) {
                    this.readjust_fork_ratio_by_left(ext, crect.width, fork);
                } else {
                    resize_fork();
                }
            } else if ((movement & LEFT) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(ext, crect.width, fork, fork.area.width);
            }
        } else {
            if ((movement & (LEFT | RIGHT)) != 0) {
                resize_fork();
            } else if (is_left) {
                if ((movement & UP) != 0) {
                    this.readjust_fork_ratio_by_left(ext, crect.height, fork);
                } else {
                    resize_fork();
                }
            } else if ((movement & UP) != 0) {
                resize_fork();
            } else {
                this.readjust_fork_ratio_by_right(ext, crect.height, fork, fork.area.height);
            }
        }
    }
}
