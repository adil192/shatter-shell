/** The tab bar of a leaf with tabs */
export interface TabBar {
    /** Draws the bar again, after its leaf changed */
    update(): void;

    destroy(): void;
}
