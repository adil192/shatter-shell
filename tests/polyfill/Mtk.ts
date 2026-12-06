export namespace Mtk {
    export class Rectangle {
        // x/y/width/height are integer fields in the C struct
        x: number;
        y: number;
        width: number;
        height: number;

        constructor(
            properties?: Partial<{
                x: number;
                y: number;
                width: number;
                height: number;
            }>,
        ) {
            this.x = Math.trunc(properties?.x ?? 0);
            this.y = Math.trunc(properties?.y ?? 0);
            this.width = Math.trunc(properties?.width ?? 0);
            this.height = Math.trunc(properties?.height ?? 0);
        }

        static new(x: number, y: number, width: number, height: number) {
            return new Mtk.Rectangle({ x, y, width, height });
        }

        static new_empty() {
            return Rectangle.new(0, 0, 0, 0);
        }

        copy() {
            return new Mtk.Rectangle(this);
        }

        contains_point(x: number, y: number): boolean {
            x = Math.trunc(x);
            y = Math.trunc(y);
            return x >= this.x && y >= this.y && x < this.x + this.width && y < this.y + this.height;
        }

        equal(other: Mtk.Rectangle): boolean {
            return this.x == other.x && this.y == other.y && this.width == other.width && this.height == other.height;
        }
    }
}
export default Mtk;
