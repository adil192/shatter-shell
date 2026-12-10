import Mtk from 'gi://Mtk';

import type { MonitorID, MonitorWorkspaceID, WindowID } from '../common/ids.js';
import type { LayoutSizes } from '../layout_sizes.js';
import type { ShatterWindow } from '../windows/shatter_window.js';
import type { Branch, NodeJson } from './node.js';
import type { TabBar } from './tab_bar.js';
import type { WorkspaceList } from './workspace_list.js';

import { Fork, type ForkJson } from './fork.js';
import { Leaf } from './leaf.js';
import { Orientation } from './orientation.js';
import { place, place_by_keyboard, type MoveBy } from './placement.js';
import { Tree } from './tree.js';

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
    constructor(
        private readonly workspaces: WorkspaceList,
        private readonly sizes: LayoutSizes,
    ) {}

    private readonly _trees = new Set<Tree>();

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
        make_tab_bar: (leaf: Leaf) => TabBar,
        window_of: (id: WindowID) => ShatterWindow | null,
        on_primary: (monitor: MonitorID) => boolean,
        revived: Map<number, Fork>,
    ) {
        const tabbed: Leaf[] = [];

        // Windows closed while the extension was off are left out, and a fork that
        // loses a branch to them gives way to its other branch
        const revive_node = (json: NodeJson, tree: Tree): Branch | null => {
            if (json.kind === 'fork') return revive_fork(json, tree, false);
            const leaf = Leaf.fromJson(json, window_of);
            if (leaf && json.tabbed) tabbed.push(leaf);
            return leaf;
        };

        const revive_fork = (json: ForkJson, tree: Tree, root: boolean): Branch | null => {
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
            if (!right && !left.is_leaf()) {
                const child = left;
                left = child.left;
                right = child.right;
                if (kept?.kind === 'fork') revived.delete(kept.id);
            }

            const fork = Fork.fromJson(json, left, right, tree);
            revived.set(json.id, fork);
            return fork;
        };

        const open = (json: NodeJson): boolean =>
            json.kind === 'fork'
                ? open(json.left) || (json.right !== undefined && open(json.right))
                : json.ids.some(id => window_of(id) !== null);

        for (const [saved, [monitor, workspace]] of json.trees) {
            if (!open(saved)) continue;
            const place = this.workspaces.at(workspace) ?? this.workspaces.active();
            const tree = new Tree(monitor, place, on_primary(monitor), this.workspaces, tree => {
                const root = revive_fork(saved, tree, true);
                if (!root || root.is_leaf()) throw new Error('a saved tree with open windows lost its root');
                return root;
            });
            this._trees.add(tree);
        }

        for (const leaf of tabbed) {
            leaf.create_tab_bar(make_tab_bar);
            leaf.tab_bar?.redraw();
        }
    }

    /**
     * Puts a window back on a side of a fork, as when it's shown again after being minimized. A fork
     * with two sides moves them into a new fork on the other side, lined up and split as they were,
     * and turns to fit its area, which undoes what {@link detach} did when the window left.
     */
    attach_fork(fork: Fork, window: ShatterWindow, is_left: boolean) {
        const node = new Leaf(window);

        if (fork.right) {
            const orientation = fork.orientation;
            const ratio = fork.length_left / fork.length();

            fork.rebalance_orientation();
            fork.orientation_changed = false;
            fork.set_ratio(fork.length() / 2);

            const area = is_left ? fork.area_of_right(this.sizes) : fork.area_of_left(this.sizes);
            const sides = this.create_fork(fork.left, fork.right, area, fork.tree, orientation);
            sides.set_ratio(Math.round(ratio * sides.length()));

            if (is_left) {
                fork.right = sides;
                fork.left = node;
            } else {
                fork.left = sides;
                fork.right = node;
            }
        } else if (is_left) {
            fork.right = fork.left;
            fork.left = node;
        } else {
            fork.right = node;
        }
    }

    /** Puts an unminimized window back where it was, if that place is still in a tree. The fork to lay out, or null. */
    return_window(window: ShatterWindow): Fork | null {
        const place = window.take_return();
        if (place === null) return null;

        if ('left' in place) {
            this.attach_fork(place.fork, window, place.left);
        } else {
            place.tabs.insert(window, true);
            place.tabs.activate(window.id);
        }
        return place.fork;
    }

    attach_stack(stack: Leaf, fork: Fork, window: ShatterWindow, stack_from_left: boolean): Fork | null {
        stack.insert(window, stack_from_left);
        if (window.has_focus()) stack.activate(window.id);

        return fork;
    }

    /** Attaches a `new` window to the fork which `onto` is attached to. */
    attach_window(
        onto: ShatterWindow,
        new_window: ShatterWindow,
        place_by: MoveBy,
        stack_from_left: boolean,
    ): Fork | null {
        const leaf = onto.leaf;
        const fork = leaf?.parent;
        if (!leaf || !fork) return null;

        if (leaf.tabbed) return this.attach_stack(leaf, fork, new_window, stack_from_left);

        const on_left = fork.left === leaf;
        const side = on_left ? fork.left : fork.right;
        if (!side) return null;

        const new_node = new Leaf(new_window);
        if (on_left && !fork.right) {
            fork.right = new_node;
            fork.set_ratio(fork.length() / 2);
            if ('src' in place_by) place_by_keyboard(fork, place_by.src);
        } else {
            const area = on_left ? fork.area_of_left(this.sizes) : fork.area_of_right(this.sizes);
            const split = this.create_fork(side, new_node, area, fork.tree);
            if (on_left) {
                fork.left = split;
            } else {
                fork.right = split;
            }
            place(split, place_by, new_node);
        }

        return fork;
    }

    /** Creates a fork, lined up as `orientation` says, or else to fit `area` */
    create_fork(
        left: Branch,
        right: Branch | null,
        area: Mtk.Rectangle,
        tree: Tree,
        orientation: Orientation = area.width > area.height ? Orientation.HORIZONTAL : Orientation.VERTICAL,
    ): Fork {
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

    add_tree(window: ShatterWindow, area: Mtk.Rectangle, id: MonitorWorkspaceID, on_primary: boolean): Tree {
        const workspace = this.workspaces.at(id[1]) ?? this.workspaces.active();
        const tree = new Tree(id[0], workspace, on_primary, this.workspaces, tree =>
            this.create_fork(new Leaf(window), null, area, tree),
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

        if (branch?.is_leaf() && branch.windows.length > 1) {
            reflow_fork = fork;
            stack_detach = true;
            branch.remove(window);
        } else if (branch?.is_leaf()) {
            branch.destroy_tab_bar();

            if (on_left) {
                if (parent && fork.right) {
                    reflow_fork = this.reassign_child_to_parent(fork, parent, fork.right);
                } else if (fork.right) {
                    reflow_fork = fork;
                    if (fork.right.is_leaf()) {
                        fork.left = fork.right;
                        fork.right = null;
                    } else {
                        this.reassign_children_to_parent(fork, fork.right);
                    }
                } else {
                    this.delete_fork(fork);
                }
            } else if (parent) {
                reflow_fork = this.reassign_child_to_parent(fork, parent, fork.left);
            } else {
                reflow_fork = fork;

                if (fork.left.is_leaf()) {
                    fork.right = null;
                } else {
                    this.reassign_children_to_parent(fork, fork.left);
                }
            }
        }

        // A fork left with one side turns to fit its area, for the window that joins it next. One that
        // still has two keeps them lined up as they were.
        if (reflow_fork && !stack_detach && reflow_fork.right === null) {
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
                if (!node.is_leaf()) forks.push(node);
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

    *iter(start: Fork) {
        let fork: Fork | undefined = start;
        const forks = Array.from<Fork>({ length: 2 });

        while (fork) {
            {
                if (!fork.left.is_leaf()) forks.push(fork.left);
                yield fork.left;
            }

            if (fork.right) {
                if (!fork.right.is_leaf()) forks.push(fork.right);
                yield fork.right;
            }

            fork = forks.pop()!;
        }
    }

    /**
     * Reassigns the child of a fork to the parent
     */
    private reassign_child_to_parent(child: Fork, parent: Fork, branch: Branch): Fork {
        if (parent.left === child) {
            parent.left = branch;
        } else {
            parent.right = branch;
        }

        this.delete_fork(child);

        return parent;
    }

    /** Moves the sides of a child fork up to its parent, along with how the child had them lined up and split */
    private reassign_children_to_parent(parent: Fork, child: Fork) {
        const ratio = child.length_left / child.length();
        parent.left = child.left;
        parent.right = child.right;
        parent.restore(child.orientation, ratio);

        this.delete_fork(child);
    }
}
