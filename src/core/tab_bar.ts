/** The tab bar of a stack */
export interface TabBar {
    /** Draws the bar again, after its stack changed */
    update(): void;

    destroy(): void;
}
