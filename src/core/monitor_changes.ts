/**
 * What happens to the tiling trees when monitors are added or removed.
 */

import Mtk from 'gi://Mtk';

/** A monitor's area, and the part of it that windows may use */
export type MonitorInfo = {
    area: Mtk.Rectangle;
    ws: Mtk.Rectangle;
};

/** The part of a tiling tree that monitor changes need */
type _Tree = {
    monitor: MonitorID;
};

/** Where a tree should be after the monitors changed */
export interface Migration<Tree extends _Tree> {
    tree: Tree;
    monitor: MonitorID;
    /** The part of `monitor` that windows may use */
    work_area: Mtk.Rectangle;
    /**
     * Whether the tree followed a monitor change and so needs a new workspace.
     * Can be true even if the monitor stayed the same.
     */
    moved: boolean;
}

/**
 * Works out where each monitor's trees should go, from where their windows ended up.
 *
 * Windows that were on the old primary monitor go to the new primary one.
 *
 * @param placements Each window's monitor before and after the change
 */
export function monitor_changes(
    placements: Iterable<[before: MonitorID, now: MonitorID]>,
    old_primary: MonitorID,
    new_primary: MonitorID,
): Map<MonitorID, MonitorID> {
    const changes = new Map<MonitorID, MonitorID>();

    for (const [before, now] of placements) {
        // When a monitor's windows ended up on different monitors, the last one wins
        changes.set(before, before === old_primary ? new_primary : now);
    }

    return changes;
}

/** The monitors whose trees stay on them */
export function unchanged_monitors(changes: Map<MonitorID, MonitorID>): Set<MonitorID> {
    const unchanged = new Set<MonitorID>();

    for (const [before, now] of changes) {
        if (before === now) unchanged.add(now);
    }

    return unchanged;
}

/**
 * Works out which monitor each tree should be on after the monitors changed, and updates
 * `tree.monitor` to match.
 *
 * Trees whose monitor is gone and not replaced are left out.
 */
export function plan_migrations<Tree extends _Tree>(
    trees: Iterable<Tree>,
    changes: Map<MonitorID, MonitorID>,
    monitors: Map<MonitorID, MonitorInfo>,
): Array<Migration<Tree>> {
    const migrations: Array<Migration<Tree>> = [];

    for (const tree of trees) {
        const before = tree.monitor;
        // Only one step: `changes` already says where the tree's windows are now
        const now = changes.get(before);
        const target = now === undefined ? undefined : monitors.get(now);
        let migration: Migration<Tree> | null = null;

        if (now !== undefined && target) {
            tree.monitor = now;
            migration = { tree, monitor: now, work_area: target.ws, moved: true };
        } else {
            const monitor = monitors.get(before);
            if (monitor) migration = { tree, monitor: before, work_area: monitor.ws, moved: false };
        }

        if (migration) migrations.push(migration);
    }

    return migrations;
}

/**
 * Picks the workspace for a tree that moved to `monitor`.
 *
 * The first tree to arrive gets workspace 0, later ones get an unused workspace.
 *
 * @param claimed Monitors whose workspace 0 is taken; updated by this call
 */
export function workspace_on(
    monitor: MonitorID,
    claimed: Set<MonitorID>,
    unused_workspace: (monitor: MonitorID) => WorkspaceID,
): WorkspaceID | 0 {
    if (claimed.has(monitor)) return unused_workspace(monitor);

    claimed.add(monitor);
    return 0;
}

/** The lowest workspace number that isn't in `occupied` */
export function lowest_unused_workspace(occupied: number[]): number {
    let workspace = 0;
    while (occupied.includes(workspace)) workspace += 1;
    return workspace;
}
