/** A monitor's index in mutter; -1 when a window is on none */
export type MonitorID = number & { readonly __type: unique symbol };

/** A workspace's index in mutter; -1 once it has been removed */
export type WorkspaceID = number & { readonly __type: unique symbol };

export type MonitorWorkspaceID = [monitor: MonitorID, workspace: WorkspaceID];

export type SignalID = number;

/** The ID of a window: mutter's stable sequence for it, which it never reuses */
export type WindowID = number;

function is_monitor(index: number): index is MonitorID {
    return Number.isInteger(index);
}

function is_workspace(index: number): index is WorkspaceID {
    return Number.isInteger(index);
}

/** Mutter's monitor index as a MonitorID */
export function monitorID(index: number): MonitorID {
    if (!is_monitor(index)) throw new RangeError(`not a monitor index: ${index}`);
    return index;
}

/** Mutter's workspace index as a WorkspaceID */
export function workspaceID(index: number): WorkspaceID {
    if (!is_workspace(index)) throw new RangeError(`not a workspace index: ${index}`);
    return index;
}
