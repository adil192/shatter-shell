export interface Layout {
    readonly gap_inner: number;

    readonly gap_inner_half: number;

    tab_height(): number;

    manually_moved(): boolean;
}
