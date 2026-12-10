import type { WorkspaceList } from '../../core/tree/tree.js';

export class MutterWorkspaces implements WorkspaceList {
    /** Each workspace's index when they were last listed; a lookup checks it with one call to mutter */
    private readonly indices = new Map<object, number>();

    index_of(workspace: object): number {
        const manager = global.workspace_manager;
        const cached = this.indices.get(workspace);
        if (cached !== undefined && manager.get_workspace_by_index(cached) === workspace) return cached;

        this.indices.clear();
        for (let index = 0; index < manager.get_n_workspaces(); index += 1) {
            const listed = manager.get_workspace_by_index(index);
            if (listed) this.indices.set(listed, index);
        }

        return this.indices.get(workspace) ?? -1;
    }

    at(index: number): object | null {
        return global.workspace_manager.get_workspace_by_index(index);
    }

    active(): object {
        return global.workspace_manager.get_active_workspace();
    }
}
