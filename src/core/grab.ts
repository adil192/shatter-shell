import type Mtk from 'gi://Mtk';

import { nearest_side, overlay_area, Side } from './geom.js';

export interface Target {
    frame: Mtk.Rectangle;
    sibling: boolean;
    fork_area: Mtk.Rectangle;
    dragged_from_stack: boolean;
}

export class Grab {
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
