/**
 * What happens to the tiling trees when monitors are added or removed.
 */

import Mtk from 'gi://Mtk';

import { workspaceID } from './ids.js';

/** A monitor's area, and the part of it that windows may use */
export type MonitorInfo = {
    area: Mtk.Rectangle;
    ws: Mtk.Rectangle;
};

/** The part of a tiling tree that monitor changes need */
type _Tree = {
    monitor: MonitorID;
    workspace: WorkspaceID | null;
};

/** Where a tree should be after the monitors changed */
export interface Migration<Tree extends _Tree> {
    tree: Tree;
    monitor: MonitorID;
    workspace: WorkspaceID;
    /** The part of `monitor` that windows may use */
    work_area: Mtk.Rectangle;
}

export type MigrationConflict<Tree extends _Tree> = {
    tree: Tree;
    monitor: MonitorID;
};

export type MigrationPlan<Tree extends _Tree> = {
    migrations: Array<Migration<Tree>>;
    conflicts: Array<MigrationConflict<Tree>>;
};

export type TreeSnapshot<Tree extends _Tree> = Readonly<{
    tree: Tree;
    monitor: MonitorID;
    workspace: WorkspaceID | null;
    order: number;
}>;

/**
 * Maps old MonitorIDs onto their new MonitorIDs.
 *
 * GNOME can renumber monitors arbitrarily
 * when one gets dis/connected,
 * so we compare them by monitor geometry.
 */
export function match_monitors(
    previous: Map<MonitorID, MonitorInfo>,
    current: Map<MonitorID, MonitorInfo>,
    old_primary: MonitorID,
    new_primary: MonitorID,
): Map<MonitorID, MonitorID> {
    const changes = new Map<MonitorID, MonitorID>();
    const claimed: MonitorID[] = [];
    claimed.length = current.size;

    // First, go through previous monitors and try to find a current monitor with the same area.
    const current_keys = [...current.keys()];
    for (const [prevID, prevInfo] of previous) {
        const currID = current_keys.find(index => {
            if (claimed.includes(index)) return false;
            const previous_area = prevInfo.area;
            const current_area = current.get(index)!.area;
            return current_area.equal(previous_area);
        });
        if (currID === undefined) continue;

        changes.set(prevID, currID);
        claimed.push(currID);
    }

    // Map old primary to new primary, if unclaimed.
    if (!changes.has(old_primary) && !claimed.includes(new_primary)) {
        changes.set(old_primary, new_primary);
        claimed.push(new_primary);
    }

    // Preserve monitor IDs if the number of monitors hasn't changed.
    if (previous.size === current.size) {
        for (const monitorID of previous.keys()) {
            // This monitor no longer exists.
            if (!current.has(monitorID)) continue;
            // This monitor has already been claimed.
            if (claimed.includes(monitorID)) continue;
            // This monitor has already been mapped to another.
            if (changes.has(monitorID)) continue;

            changes.set(monitorID, monitorID);
            claimed.push(monitorID);
        }
    }

    // Any monitor we have no match for has been disconnected.
    for (const old of previous.keys()) {
        if (!changes.has(old)) changes.set(old, new_primary);
    }

    return changes;
}

/**
 * Snapshots every toplevel tree with its previous monitor/workspace and iteration order.
 *
 * @returns {object} { occupied, movers } - Maps of occupied workspaces and tree snapshots.
 */
export function snapshot_monitors<Tree extends _Tree>(
    trees: Iterable<Tree>,
    changes: Map<MonitorID, MonitorID>,
    monitors: Map<MonitorID, MonitorInfo>,
    primary: MonitorID,
    /**
     * `workspaces-only-on-primary` pins every non-primary monitor to workspace 0,
     * so only one tree can legitimately live there.
     */
    is_pinned: (monitor: MonitorID) => boolean = () => false,
): {
    occupied: Map<MonitorID, Set<WorkspaceID>>;
    movers: Map<MonitorID, TreeSnapshot<Tree>[]>;
} {
    const snapshots: TreeSnapshot<Tree>[] = Array.from(trees, (tree, order) => ({
        tree,
        monitor: tree.monitor,
        workspace: tree.workspace,
        order,
    }));

    // A tree whose monitor survived keeps its slot, and reserves it against
    // the trees arriving from a monitor that did not.
    const occupied = new Map<MonitorID, Set<WorkspaceID>>();
    const movers = new Map<MonitorID, TreeSnapshot<Tree>[]>();
    for (const snapshot of snapshots) {
        let target = changes.get(snapshot.monitor) ?? snapshot.monitor;
        if (target === undefined || !monitors.has(target)) {
            // This should not happen, but just map to the primary monitor.
            target = primary;
        }
        if (
            is_pinned(target)
            && (snapshot.workspace !== 0 || occupied.get(target)?.has(0) || movers.get(target)?.length)
        ) {
            // Pinned monitors only support workspace 0. Move others to primary monitor.
            target = primary;
        }

        if (target === snapshot.monitor) {
            let workspaces = occupied.get(target);
            if (!workspaces) occupied.set(target, (workspaces = new Set()));
            if (snapshot.workspace !== null) workspaces.add(snapshot.workspace);
        } else {
            let moved = movers.get(target);
            if (!moved) movers.set(target, (moved = []));
            moved.push(snapshot);
        }
    }

    return { occupied, movers };
}

/**
 * Plans tree re-homing after a monitor change.
 */
export function plan_migrations<Tree extends _Tree>(
    monitors: Map<MonitorID, MonitorInfo>,
    occupied: Map<MonitorID, Set<WorkspaceID>>,
    movers: Map<MonitorID, TreeSnapshot<Tree>[]>,
): Array<Migration<Tree>> {
    const migrations: Array<Migration<Tree>> = [];

    // Nothing needs to be re-homed.
    if (movers.size === 0) return [];

    for (const [monitor, snapshot] of movers) {
        const work_area = monitors.get(monitor)?.ws;
        if (!work_area) continue;

        // Keep each original monitor's trees contiguous, and
        // each workspace's trees in the order they were laid
        // out, so the arrangement survives the re-homing.
        // Trees whose workspace is gone come last, so they
        // don't displace the others.
        snapshot.sort(
            (a, b) =>
                a.monitor - b.monitor
                || (a.workspace ?? Number.MAX_SAFE_INTEGER) - (b.workspace ?? Number.MAX_SAFE_INTEGER)
                || a.order - b.order,
        );

        let next = workspaceID(0);
        const taken = occupied.get(monitor) ?? new Set<WorkspaceID>();
        for (const { tree } of snapshot) {
            while (taken.has(next)) next = workspaceID(next + 1);
            const workspace = next;
            taken.add(workspace);

            migrations.push({
                tree,
                monitor,
                workspace,
                work_area: work_area.copy(),
            });
        }
    }

    return migrations;
}
