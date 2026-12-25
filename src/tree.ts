import type Meta from 'gi://Meta';

import type { Entity } from './ecs.js';
import type { Fork } from './fork.js';

import { workspaceID } from './core/ids.js';

export type TreeJson = {
    root: Entity;
    monitor: MonitorID;
    workspace: WorkspaceID;
};

/** A binary tree of forks, which tiles the windows on one workspace of one monitor. */
export class Tree {
    /** The root fork which contains all other nodes in this tree. */
    root!: Fork;

    /** The monitor that every fork in this tree is on. */
    monitor: MonitorID;

    /** The workspace itself, since its index changes when other workspaces are removed or moved. */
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
        for (let index = 0; index < global.workspace_manager.get_n_workspaces(); index += 1) {
            if (global.workspace_manager.get_workspace_by_index(index) === this.workspace) {
                return workspaceID(index);
            }
        }
        return workspaceID(-1);
    }

    is_on(workspace: WorkspaceID): boolean {
        return global.workspace_manager.get_workspace_by_index(workspace) === this.workspace;
    }
}
