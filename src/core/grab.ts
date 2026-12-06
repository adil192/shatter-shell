import type Mtk from 'gi://Mtk';

import { nearest_side, overlay_area, Side } from './geom.js';

export interface Target {
    frame: Mtk.Rectangle;
    sibling: boolean;
    fork_area: Mtk.Rectangle;
    /** Whether the dragged window is in a stack (not the target) */
    in_stack: boolean;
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

        const area = target.sibling && !target.in_stack ? target.fork_area : target.frame;
        return overlay_area(area, nearest_side(pointer, area, stacking_with_mouse).side);
    }
}
