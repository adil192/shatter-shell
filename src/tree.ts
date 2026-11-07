import type Meta from 'gi://Meta';

import type { Entity } from './ecs.js';
import type { Fork } from './fork.js';

import { workspaceID } from './core/ids.js';

export type TreeJson = {
    root: Entity;
    monitor: MonitorID;
    workspace: WorkspaceID;
};

export class Tree {
    root!: Fork;

    monitor: MonitorID;

    workspace: Meta.Workspace;

    on_primary_display: boolean;

    constructor(monitor: MonitorID, workspace: Meta.Workspace) {
        this.monitor = monitor;
        this.workspace = workspace;
        this.on_primary_display = global.display.get_primary_monitor() === monitor;
    }

    toJson(): TreeJson {
        return { root: this.root.entity, monitor: this.monitor, workspace: this.index() };
    }

    move_to(workspace: Meta.Workspace) {
        this.workspace = workspace;
    }

    /** -1 once mutter has removed the workspace */
    index(): WorkspaceID {
        const manager = global.workspace_manager;
        for (let index = 0; index < manager.get_n_workspaces(); index += 1) {
            if (manager.get_workspace_by_index(index) === this.workspace) return workspaceID(index);
        }
        return workspaceID(-1);
    }

    is_on(workspace: WorkspaceID): boolean {
        return global.workspace_manager.get_workspace_by_index(workspace) === this.workspace;
    }
}
