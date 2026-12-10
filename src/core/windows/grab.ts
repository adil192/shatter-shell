import type Mtk from 'gi://Mtk';

import type { ShatterWindow } from './shatter_window.js';

import { nearest_side, overlay_area, Side } from '../geom.js';
import * as movement from '../movement.js';
import { Movement } from '../movement.js';

export enum GrabKind {
    MouseMove,
    KeyboardMove,
    Resize,
    OverviewDrag,
}

export enum DropAction {
    None,
    Reflow,
    Place,
}

export interface Target {
    frame: Mtk.Rectangle;
    sibling: boolean;
    fork_area: Mtk.Rectangle;
    dragged_from_stack: boolean;
}

export class Grab {
    private session: { window: ShatterWindow; rect: Mtk.Rectangle } | null = null;

    get window(): ShatterWindow | null {
        return this.session?.window ?? null;
    }

    holds(window: ShatterWindow): boolean {
        return this.session?.window === window;
    }

    /** @returns Whether to preview where the window would go */
    start(window: ShatterWindow, kind: GrabKind, in_overview: boolean): boolean {
        this.session = { window, rect: window.frame().copy() };

        return kind === GrabKind.MouseMove && !in_overview;
    }

    cancel() {
        this.session = null;
    }

    dropped(window: ShatterWindow, pointer: [x: number, y: number], in_tree: boolean): DropAction {
        const start = this.session?.rect;
        if (start === undefined) return DropAction.None;

        const { x, y } = window.frame();
        if (start.x === x && start.y === y) return DropAction.None;

        return start.contains_point(...pointer) && !in_tree ? DropAction.Reflow : DropAction.Place;
    }

    /** NONE after a click on a resize edge, which begins and ends a grab */
    resized(window: ShatterWindow): Movement {
        const start = this.session?.rect;
        return start === undefined ? Movement.NONE : movement.calculate(start, window.frame());
    }

    overlay_for(
        pointer: [x: number, y: number],
        empty_area: Mtk.Rectangle | null,
        target: Target | null,
        stacking_with_mouse: boolean,
    ): Mtk.Rectangle | null {
        if (empty_area !== null) return overlay_area(empty_area, Side.CENTER);
        if (target === null) return null;

        const area = target.sibling && !target.dragged_from_stack ? target.fork_area : target.frame;
        const { side } = nearest_side(pointer, area, stacking_with_mouse);
        return overlay_area(area, side);
    }
}
