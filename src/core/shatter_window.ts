import type Mtk from 'gi://Mtk';

import type { NodeLeaf } from './node.js';

/**
 * An interface for a window.
 */
export interface ShatterWindow {
    readonly id: WindowID;

    leaf: NodeLeaf | null;

    minimum_size(): [number, number];

    frame(): Mtk.Rectangle;

    move(rect: Mtk.Rectangle): void;

    change_workspace(workspace: WorkspaceID): void;

    has_focus(): boolean;
}
