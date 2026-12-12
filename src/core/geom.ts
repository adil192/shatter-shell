import Mtk from 'gi://Mtk';

/** Something with a frame, such as a `Meta.Window` */
interface Framed {
    get_frame_rect(): Mtk.Rectangle;
}

export enum Side {
    LEFT,
    TOP,
    RIGHT,
    BOTTOM,
    CENTER,
}

export function xend(rect: Mtk.Rectangle): number {
    return rect.x + rect.width;
}

function xcenter(rect: Mtk.Rectangle): number {
    return rect.x + rect.width / 2;
}

export function yend(rect: Mtk.Rectangle): number {
    return rect.y + rect.height;
}

function ycenter(rect: Mtk.Rectangle): number {
    return rect.y + rect.height / 2;
}

/** `rect` as text, for logs */
export function fmt(rect: Mtk.Rectangle): string {
    return `Rect(${[rect.x, rect.y, rect.width, rect.height]})`;
}

/** Where `a` and `b` overlap, or null if they don't; rectangles that only touch don't overlap */
export function intersection(a: Mtk.Rectangle, b: Mtk.Rectangle): Mtk.Rectangle | null {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const width = Math.min(xend(a), xend(b)) - x;
    const height = Math.min(yend(a), yend(b)) - y;

    return width > 0 && height > 0 ? Mtk.Rectangle.new(x, y, width, height) : null;
}

/** Shrinks `rect` in place to the part of it inside `bounds`; leaves it alone if they don't overlap */
export function clamp(rect: Mtk.Rectangle, bounds: Mtk.Rectangle) {
    const overlap = intersection(rect, bounds);
    if (!overlap) return;

    rect.x = overlap.x;
    rect.y = overlap.y;
    rect.width = overlap.width;
    rect.height = overlap.height;
}

/** Adds each field of `delta` to `rect`, in place */
export function add(rect: Mtk.Rectangle, delta: Mtk.Rectangle) {
    rect.x += delta.x;
    rect.y += delta.y;
    rect.width += delta.width;
    rect.height += delta.height;
}

/** How much each field changes going from `from` to `to` */
export function diff(from: Mtk.Rectangle, to: Mtk.Rectangle): Mtk.Rectangle {
    return new Mtk.Rectangle({
        x: to.x - from.x,
        y: to.y - from.y,
        width: to.width - from.width,
        height: to.height - from.height,
    });
}

function center(rect: Mtk.Rectangle): [number, number] {
    return [xcenter(rect), ycenter(rect)];
}

function north(rect: Mtk.Rectangle): [number, number] {
    return [xcenter(rect), rect.y];
}

function east(rect: Mtk.Rectangle): [number, number] {
    return [xend(rect), ycenter(rect)];
}

function south(rect: Mtk.Rectangle): [number, number] {
    return [xcenter(rect), yend(rect)];
}

function west(rect: Mtk.Rectangle): [number, number] {
    return [rect.x, ycenter(rect)];
}

function distance([ax, ay]: [number, number], [bx, by]: [number, number]): number {
    return Math.sqrt(Math.pow(bx - ax, 2) + Math.pow(by - ay, 2));
}

function directional_distance(
    a: Mtk.Rectangle,
    b: Mtk.Rectangle,
    fn_a: (rect: Mtk.Rectangle) => [number, number],
    fn_b: (rect: Mtk.Rectangle) => [number, number],
) {
    return distance(fn_a(a), fn_b(b));
}

export function upward_distance(win_a: Framed, win_b: Framed) {
    return directional_distance(win_a.get_frame_rect(), win_b.get_frame_rect(), south, north);
}

export function rightward_distance(win_a: Framed, win_b: Framed) {
    return directional_distance(win_a.get_frame_rect(), win_b.get_frame_rect(), west, east);
}

export function downward_distance(win_a: Framed, win_b: Framed) {
    return directional_distance(win_a.get_frame_rect(), win_b.get_frame_rect(), north, south);
}

export function leftward_distance(win_a: Framed, win_b: Framed) {
    return directional_distance(win_a.get_frame_rect(), win_b.get_frame_rect(), east, west);
}

/**
 * The side of `rect` whose middle is nearest to `origin`, and how far away it is.
 *
 * @param stacking_with_mouse Whether the center of `rect` counts as a side too
 */
export function nearest_side(
    origin: [number, number],
    rect: Mtk.Rectangle,
    stacking_with_mouse: boolean,
): { side: Side; distance: number } {
    const left = west(rect),
        top = north(rect),
        right = east(rect),
        bottom = south(rect),
        ctr = center(rect);

    const left_distance = distance(origin, left),
        top_distance = distance(origin, top),
        right_distance = distance(origin, right),
        bottom_distance = distance(origin, bottom),
        center_distance = distance(origin, ctr);

    let nearest =
        left_distance < right_distance
            ? { side: Side.LEFT, distance: left_distance }
            : { side: Side.RIGHT, distance: right_distance };

    if (top_distance < nearest.distance) nearest = { side: Side.TOP, distance: top_distance };
    if (bottom_distance < nearest.distance) nearest = { side: Side.BOTTOM, distance: bottom_distance };
    if (stacking_with_mouse && center_distance < nearest.distance) {
        nearest = { side: Side.CENTER, distance: center_distance };
    }

    return nearest;
}

/** The part of `area` that a window dropped at `side` of it would take: half of it, or all of it at the center */
export function overlay_area(area: Mtk.Rectangle, side: Side): Mtk.Rectangle {
    const { x, y, width, height } = area;

    switch (side) {
        case Side.LEFT:
            return Mtk.Rectangle.new(x, y, width / 2, height);
        case Side.RIGHT:
            return Mtk.Rectangle.new(x + width / 2, y, width / 2, height);
        case Side.TOP:
            return Mtk.Rectangle.new(x, y, width, height / 2);
        case Side.BOTTOM:
            return Mtk.Rectangle.new(x, y + height / 2, width, height / 2);
        case Side.CENTER:
            return Mtk.Rectangle.new(x, y, width, height);
    }
}

export function shortest_side(origin: [number, number], rect: Mtk.Rectangle): number {
    let shortest = distance(origin, west(rect));
    shortest = Math.min(shortest, distance(origin, north(rect)));
    shortest = Math.min(shortest, distance(origin, east(rect)));
    return Math.min(shortest, distance(origin, south(rect)));
}

export type MtkRectangleJson = [x: number, y: number, width: number, height: number];
export function rectToJson(rect: Mtk.Rectangle): MtkRectangleJson {
    return [rect.x, rect.y, rect.width, rect.height];
}
export function rectFromJson(json: MtkRectangleJson): Mtk.Rectangle {
    if (json.length !== 4) throw Error('Invalid Mtk.Rectangle json');
    return Mtk.Rectangle.new(json[0], json[1], json[2], json[3]);
}
