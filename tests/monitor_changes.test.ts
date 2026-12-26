import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { monitorID, workspaceID } from '../src/core/ids.js';
import { type MonitorInfo, match_monitors, plan_migrations, snapshot_monitors } from '../src/core/monitor_changes.js';

const rect = (x: number, width = 100): Mtk.Rectangle => Mtk.Rectangle.new(x, 0, width, 100);
const info = (x: number, width = 100): MonitorInfo => ({ area: rect(x, width), ws: rect(x, width) });

describe('match_monitors', () => {
    test('matches old monitor IDs to new IDs by geometry', () => {
        const changes = match_monitors(
            new Map([
                [monitorID(0), info(0)],
                [monitorID(1), info(100)],
            ]),
            new Map([
                [monitorID(0), info(100)],
                [monitorID(1), info(0)],
            ]),
            monitorID(0),
            monitorID(1),
        );

        assert.deepEqual(
            [...changes],
            [
                [0, 1],
                [1, 0],
            ],
        );
    });

    test('falls back to the same IDs for rearranged or resized displays', () => {
        const changes = match_monitors(
            new Map([
                [monitorID(0), info(0)],
                [monitorID(1), info(100)],
            ]),
            new Map([
                [monitorID(0), info(-100)],
                [monitorID(1), info(100, 200)],
            ]),
            monitorID(0),
            monitorID(0),
        );

        assert.deepEqual(
            [...changes],
            [
                [0, 0],
                [1, 1],
            ],
        );
    });

    test('maps disconnected monitors to the primary', () => {
        const changes = match_monitors(
            new Map([
                [monitorID(0), info(0)],
                [monitorID(1), info(100)],
                [monitorID(2), info(200)],
            ]),
            new Map([[monitorID(0), info(0)]]),
            monitorID(0),
            monitorID(0),
        );

        assert.deepEqual(
            [...changes],
            [
                [0, 0],
                [1, 0],
                [2, 0],
            ],
        );
    });

    test('sends an unmatched old primary to the new primary', () => {
        const changes = match_monitors(
            new Map([
                [monitorID(0), info(0)],
                [monitorID(1), info(100)],
            ]),
            new Map([
                [monitorID(0), info(100)],
                [monitorID(1), info(200)],
            ]),
            monitorID(0),
            monitorID(1),
        );

        assert.equal(changes.get(monitorID(0)), monitorID(1));
    });

    test('prefers matching by geometry over mapping primary to primary', () => {
        const changes = match_monitors(
            new Map([
                [monitorID(0), info(0)],
                [monitorID(1), info(100)],
            ]),
            new Map([
                [monitorID(0), info(0)],
                [monitorID(1), info(100)],
            ]),
            // Primary monitor changed from 0 to 1.
            monitorID(0),
            monitorID(1),
        );

        // Monitor 0 stays as 0 despite primary monitor changing.
        assert.equal(changes.get(monitorID(0)), monitorID(0));
    });
});

describe('snapshot_monitors', () => {
    test('reserves surviving slots and snapshots movers before later changes', () => {
        const trees = [
            { name: 'moving-workspace-1', monitor: monitorID(1), workspace: workspaceID(1) },
            { name: 'surviving-workspace-2', monitor: monitorID(0), workspace: workspaceID(2) },
            { name: 'moving-workspace-0', monitor: monitorID(1), workspace: workspaceID(0) },
            { name: 'surviving-workspace-0', monitor: monitorID(0), workspace: workspaceID(0) },
            { name: 'moving-from-monitor-2', monitor: monitorID(2), workspace: workspaceID(0) },
        ];
        const work_area = rect(0);
        const result = snapshot_monitors(
            trees,
            new Map([
                [monitorID(0), monitorID(0)],
                [monitorID(1), monitorID(0)],
                [monitorID(2), monitorID(0)],
            ]),
            new Map([[monitorID(0), { area: rect(0), ws: work_area }]]),
            monitorID(0),
        );

        assert.deepEqual([...result.occupied], [[monitorID(0), new Set([workspaceID(2), workspaceID(0)])]]);
        assert.deepEqual(
            result.movers
                .get(monitorID(0))
                ?.map(({ tree, monitor, workspace, order }) => [tree.name, monitor, workspace, order]),
            [
                ['moving-workspace-1', monitorID(1), workspaceID(1), 0],
                ['moving-workspace-0', monitorID(1), workspaceID(0), 2],
                ['moving-from-monitor-2', monitorID(2), workspaceID(0), 4],
            ],
        );
    });
});

describe('plan_migrations', () => {
    test('moves a tree whose workspace is gone first, and reserves no slot for one that stays', () => {
        const trees = [
            { name: 'staying', monitor: monitorID(0), workspace: null },
            { name: 'moving-workspace-0', monitor: monitorID(1), workspace: workspaceID(0) },
            { name: 'moving', monitor: monitorID(1), workspace: null },
        ];
        const monitors = new Map([[monitorID(0), info(0)]]);
        const { occupied, movers } = snapshot_monitors(
            trees,
            new Map([
                [monitorID(0), monitorID(0)],
                [monitorID(1), monitorID(0)],
            ]),
            monitors,
            monitorID(0),
        );

        assert.deepEqual(
            plan_migrations(monitors, occupied, movers).map(({ tree, workspace }) => [tree.name, workspace]),
            [
                ['moving', 0],
                ['moving-workspace-0', 1],
            ],
        );
    });

    test('uses the pre-delay snapshot to order movers and reserve surviving slots', () => {
        const trees = [
            { name: 'moving-workspace-1', monitor: monitorID(1), workspace: workspaceID(1) },
            { name: 'surviving-workspace-2', monitor: monitorID(0), workspace: workspaceID(2) },
            { name: 'moving-workspace-0', monitor: monitorID(1), workspace: workspaceID(0) },
            { name: 'surviving-workspace-0', monitor: monitorID(0), workspace: workspaceID(0) },
            { name: 'moving-from-monitor-2', monitor: monitorID(2), workspace: workspaceID(0) },
        ];
        const monitors = new Map([[monitorID(0), info(0)]]);
        const snapshots = snapshot_monitors(
            trees,
            new Map([
                [monitorID(0), monitorID(0)],
                [monitorID(1), monitorID(0)],
                [monitorID(2), monitorID(0)],
            ]),
            monitors,
            monitorID(0),
        );

        // Simulate live tree placement changing during the debounce interval.
        for (const tree of trees) {
            tree.monitor = monitorID(9);
            tree.workspace = workspaceID(9);
        }

        const migrations = plan_migrations(monitors, snapshots.occupied, snapshots.movers);

        assert.deepEqual(
            migrations.map(({ tree, monitor, workspace, work_area }) => [tree.name, monitor, workspace, work_area]),
            [
                ['moving-workspace-0', 0, 1, rect(0)],
                ['moving-workspace-1', 0, 3, rect(0)],
                ['moving-from-monitor-2', 0, 4, rect(0)],
            ],
        );
        assert.notEqual(migrations[0]?.work_area, migrations[1]?.work_area);
        assert.deepEqual(
            trees.map(tree => [tree.monitor, tree.workspace]),
            trees.map(() => [9, 9]),
        );
    });

    test('moves secondary workspaces and workspace zero conflicts to the primary monitor', () => {
        const survivor = { monitor: monitorID(1), workspace: workspaceID(0) };
        const collision = { monitor: monitorID(2), workspace: workspaceID(0) };
        const secondary_workspace = { monitor: monitorID(1), workspace: workspaceID(1) };
        const monitors = new Map([
            [monitorID(0), info(0)],
            [monitorID(1), info(100)],
        ]);
        const result = snapshot_monitors(
            [survivor, collision, secondary_workspace],
            new Map([
                [monitorID(1), monitorID(1)],
                [monitorID(2), monitorID(1)],
            ]),
            monitors,
            monitorID(0),
            monitor => monitor === monitorID(1),
        );

        assert.deepEqual([...result.occupied], [[monitorID(1), new Set([workspaceID(0)])]]);
        assert.deepEqual(
            result.movers.get(monitorID(0))?.map(({ tree, monitor, workspace }) => [tree, monitor, workspace]),
            [
                [collision, monitorID(2), workspaceID(0)],
                [secondary_workspace, monitorID(1), workspaceID(1)],
            ],
        );

        const migrations = plan_migrations(monitors, result.occupied, result.movers);
        assert.deepEqual(
            migrations.map(({ tree, monitor, workspace }) => [tree, monitor, workspace]),
            [
                [secondary_workspace, monitorID(0), workspaceID(0)],
                [collision, monitorID(0), workspaceID(1)],
            ],
        );
    });
});
