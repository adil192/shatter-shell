import type { Fork } from './fork.js';

export interface WorkspaceList {
    /** -1 if the workspace has been removed */
    index_of(workspace: object): number;

    at(index: number): object | null;

    active(): object;
}

export class Tree {
    readonly root: Fork;

    monitor: MonitorID;

    workspace: object;

    on_primary_display: boolean;

    constructor(
        monitor: MonitorID,
        workspace: object,
        on_primary_display: boolean,
        private readonly workspaces: WorkspaceList,
        make_root: (tree: Tree) => Fork,
    ) {
        this.monitor = monitor;
        this.workspace = workspace;
        this.on_primary_display = on_primary_display;
        this.root = make_root(this);
    }

    move_to(workspace: WorkspaceID) {
        const found = this.workspaces.at(workspace);
        if (found) this.workspace = found;
    }

    /** -1 once the workspace has been removed */
    index(): number {
        return this.workspaces.index_of(this.workspace);
    }

    is_on(workspace: WorkspaceID): boolean {
        return this.workspaces.at(workspace) === this.workspace;
    }
}
