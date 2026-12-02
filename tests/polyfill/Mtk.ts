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
            this.x = Math.floor(properties?.x ?? 0);
            this.y = Math.floor(properties?.y ?? 0);
            this.width = Math.floor(properties?.width ?? 0);
            this.height = Math.floor(properties?.height ?? 0);
        }

        static new(x: number, y: number, width: number, height: number) {
            return new Mtk.Rectangle({ x, y, width, height });
        }
    }
}
export default Mtk;
