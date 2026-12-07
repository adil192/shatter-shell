export type WindowId = number;

export type SavedRect = [x: number, y: number, width: number, height: number];

export type SavedFork = {
    horizontal: boolean;
    ratio: number;
    left: SavedNode;
    /** Only the root fork of a lone window has no right branch */
    right: SavedNode | null;
    /** Minimized windows that return to this fork */
    places: SavedPlace[];
};

export type SavedNode = { window: WindowId } | { stack: WindowId[]; active: WindowId } | { fork: SavedFork };

export type SavedTree = { monitor: MonitorID; workspace: WorkspaceID; root: SavedFork };

export type SavedPlace = { window: WindowId; left: boolean; stacked: boolean };

/** The monitors as they were, so that changes while locked are still noticed */
export type SavedDisplays = [primary: MonitorID, monitors: Array<[MonitorID, { area: SavedRect; ws: SavedRect }]>];

export type SavedState = {
    version: typeof VERSION;
    trees: SavedTree[];
    floating: WindowId[];
    force_tiled: WindowId[];
    snapped: WindowId[];
    displays: SavedDisplays;
};

/** Changes whenever the format does, so that a state saved by another version is dropped */
const VERSION = 1;

export function saved_state(
    trees: SavedTree[],
    floating: WindowId[],
    force_tiled: WindowId[],
    snapped: WindowId[],
    displays: SavedDisplays,
): SavedState {
    return { version: VERSION, trees, floating, force_tiled, snapped, displays };
}

/** null if nothing was saved, or another version saved it */
export function parse_saved_state(text: string): SavedState | null {
    if (!text) return null;
    try {
        const json: unknown = JSON.parse(text);
        if (typeof json !== 'object' || json === null || !('version' in json) || json.version !== VERSION) return null;
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        return json as SavedState;
    } catch {
        return null;
    }
}

function prune_node(node: SavedNode, alive: (id: WindowId) => boolean): SavedNode | null {
    if ('window' in node) return alive(node.window) ? node : null;
    if ('stack' in node) {
        const stack = node.stack.filter(alive);
        if (stack.length === 0) return null;
        return { stack, active: stack.includes(node.active) ? node.active : stack[0]! };
    }
    const fork = prune_fork(node.fork, alive);
    if (fork === null) return null;
    return fork.right === null ? fork.left : { fork };
}

function prune_fork(fork: SavedFork, alive: (id: WindowId) => boolean): SavedFork | null {
    const left = prune_node(fork.left, alive);
    const right = fork.right && prune_node(fork.right, alive);
    if (left === null || right === null) {
        const rest = left ?? right;
        return rest === null ? null : { ...fork, left: rest, right: null };
    }
    return { ...fork, left, right };
}

export function prune(state: SavedState, alive: (id: WindowId) => boolean): SavedState {
    const trees: SavedTree[] = [];
    for (const tree of state.trees) {
        let root = prune_fork(tree.root, alive);
        if (root?.right === null && 'fork' in root.left) root = root.left.fork;
        if (root !== null) trees.push({ ...tree, root });
    }
    return { ...state, trees };
}
