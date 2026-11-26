import type { Entity } from './ecs.js';
import type { Fork } from './fork.js';

export type TreeJson = {
    root: Entity;
    monitor: MonitorID;
    workspace: WorkspaceID;
};

export class Tree {
    root!: Fork;

    monitor: MonitorID;
    workspace: WorkspaceID;
    on_primary_display: boolean;

    constructor(monitor: MonitorID, workspace: WorkspaceID) {
        this.monitor = monitor;
        this.workspace = workspace;
        this.on_primary_display = global.display.get_primary_monitor() === monitor;
    }

    toJson(): TreeJson {
        return { root: this.root.entity, monitor: this.monitor, workspace: this.workspace };
    }
}
