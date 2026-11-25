import type Mtk from 'gi://Mtk';

import type { Workspace, WorkspaceList } from './core/workspace_list.js';
import type { Fork, ForkJson } from './fork.js';
import type { GShatterWindow } from './gnome/g_shatter_window.js';
import type { Layout } from './layout.js';

import { workspaceID } from './core/ids.js';
import { NodeKind } from './node.js';

export type TreeJson = {
    root: ForkJson;
    monitor: MonitorID;
    workspace: WorkspaceID;
};

export class Tree {
    root!: Fork;

    monitor: MonitorID;

    workspace: Workspace;

    on_primary_display: boolean;

    constructor(
        monitor: MonitorID,
        workspace: Workspace,
        on_primary_display: boolean,
        private readonly workspaces: WorkspaceList,
    ) {
        this.monitor = monitor;
        this.workspace = workspace;
        this.on_primary_display = on_primary_display;
    }

    toJson(): TreeJson {
        return { root: this.root.toJson(), monitor: this.monitor, workspace: this.index() };
    }

    move_to(workspace: WorkspaceID) {
        const found = this.workspaces.at(workspace);
        if (found) this.workspace = found;
    }

    migrate(
        layout: Layout,
        monitor: MonitorID,
        workspace: WorkspaceID,
        on_primary_display: boolean,
        area: Mtk.Rectangle,
    ) {
        this.monitor = monitor;
        this.move_to(workspace);
        this.on_primary_display = on_primary_display;

        for (const window of windows_of(this.root)) window.change_workspace(workspace);

        this.root.set_area(area.copy());
        this.root.lay_out(layout, area);
    }

    /** -1 once the workspace has been removed */
    index(): WorkspaceID {
        return workspaceID(this.workspaces.index_of(this.workspace));
    }

    is_on(workspace: WorkspaceID): boolean {
        return this.workspaces.at(workspace) === this.workspace;
    }
}

function* windows_of(fork: Fork): Generator<GShatterWindow> {
    for (const node of [fork.left, fork.right]) {
        if (node?.inner.kind === NodeKind.FORK) yield* windows_of(node.inner.fork);
        else if (node) yield* node.inner.windows;
    }
}
