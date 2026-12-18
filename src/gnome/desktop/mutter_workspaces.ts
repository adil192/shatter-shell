import type Meta from 'gi://Meta';

import type { WorkspaceList } from '../../core/tree/workspace_list.js';

import { workspaceID, type WorkspaceID } from '../../core/common/ids.js';

export class MutterWorkspaces implements WorkspaceList {
    /** Each workspace's index when they were last listed; a lookup checks it with one call to mutter */
    private readonly indices = new Map<Meta.Workspace, WorkspaceID>();

    index_of(workspace: Meta.Workspace): WorkspaceID {
        const manager = global.workspace_manager;
        const cached = this.indices.get(workspace);
        if (cached !== undefined && manager.get_workspace_by_index(cached) === workspace) return cached;

        this.indices.clear();
        for (let index = 0; index < manager.get_n_workspaces(); index += 1) {
            const listed = manager.get_workspace_by_index(index);
            if (listed) this.indices.set(listed, workspaceID(index));
        }

        return this.indices.get(workspace) ?? workspaceID(-1);
    }

    at(index: number): Meta.Workspace | null {
        return global.workspace_manager.get_workspace_by_index(index);
    }

    active(): Meta.Workspace {
        return global.workspace_manager.get_active_workspace();
    }
}
