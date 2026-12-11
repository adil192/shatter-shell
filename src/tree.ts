import type Meta from 'gi://Meta';
import type Mtk from 'gi://Mtk';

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

    workspace: Meta.Workspace;

    on_primary_display: boolean;

    constructor(monitor: MonitorID, workspace: Meta.Workspace) {
        this.monitor = monitor;
        this.workspace = workspace;
        this.on_primary_display = global.display.get_primary_monitor() === monitor;
    }

    toJson(): TreeJson {
        return { root: this.root.toJson(), monitor: this.monitor, workspace: this.index() };
    }

    move_to(workspace: Meta.Workspace) {
        this.workspace = workspace;
    }

    migrate(layout: Layout, monitor: MonitorID, workspace: WorkspaceID, area: Mtk.Rectangle) {
        this.monitor = monitor;
        const found = global.workspace_manager.get_workspace_by_index(workspace);
        if (found) this.move_to(found);
        this.on_primary_display = global.display.get_primary_monitor() === monitor;

        for (const window of windows_of(this.root)) window.change_workspace(workspace);

        this.root.set_area(area.copy());
        this.root.lay_out(layout, area);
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

function* windows_of(fork: Fork): Generator<GShatterWindow> {
    for (const node of [fork.left, fork.right]) {
        if (node?.inner.kind === NodeKind.FORK) yield* windows_of(node.inner.fork);
        else if (node) yield* node.inner.windows;
    }
}
