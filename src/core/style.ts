/** The extension's stylesheets, one for each of GNOME's color schemes */
export enum Style {
    /** Light mode (the default) */
    light = 'light',
    /** Light mode with high contrast */
    lightHc = 'lightHc',
    /** Dark mode */
    dark = 'dark',
    /** Dark mode with high contrast */
    darkHc = 'darkHc',
}

/** The stylesheet that goes with GNOME's color scheme and its high contrast setting */
export function style_of(dark: boolean, high_contrast: boolean): Style {
    if (dark) return high_contrast ? Style.darkHc : Style.dark;
    return high_contrast ? Style.lightHc : Style.light;
}
