import type { WorkspaceID } from '../common/ids.js';

/** A workspace of the display server, which core only compares and hands back to the WorkspaceList */
export interface Workspace {
    index(): number;
}

export interface WorkspaceList {
    /** -1 if the workspace has been removed */
    index_of(workspace: Workspace): WorkspaceID;

    at(index: number): Workspace | null;

    active(): Workspace;
}
