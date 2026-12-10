import type Mtk from 'gi://Mtk';

import type { Leaf } from '../tree/leaf.js';

/** What a window is, as far as the rules for tiling it go */
export interface WindowKind {
    /** Its role, such as `quake` for a drop-down terminal */
    role: string | null;
    /** Its minimum and maximum [width, height], where known */
    min: [number, number] | null;
    max: [number, number] | null;
    /** A normal window, not a dialog, menu or panel */
    normal: boolean;
    skips_taskbar: boolean;
    /** Transient for another window, as a dialog is */
    transient: boolean;
    wm_class: string | null;
    /** Its app's name */
    name: string;
    title: string;
}

/** The settings that decide which windows may tile */
export interface TilingRules {
    /** The [width, height] above which a window's minimum size is too big to tile, where 0 is no limit */
    oversized(): [number, number];

    /** Whether the floating exceptions float windows of this class and title */
    shall_float(wm_class: string, title: string): boolean;
}

/** A window the tiler knows. The display server's side of it is a subclass. */
export abstract class ShatterWindow {
    leaf: Leaf | null = null;

    /** The user floated this window, though it would tile */
    floating: boolean = false;

    /** The user tiled this window, though it would float */
    force_tile: boolean = false;

    constructor(readonly id: WindowId) {}

    abstract minimum_size(): [number, number];

    abstract frame(): Mtk.Rectangle;

    abstract kind(): WindowKind;

    /**
     * The user toggles floating: a window that may tile floats, and one that may not is made to
     * tile. Says whether to untile or tile it now.
     */
    toggle_floating(was_tilable: boolean): 'untile' | 'tile' {
        if (was_tilable) {
            this.force_tile = false;
            this.floating = true;
            return 'untile';
        }

        this.floating = false;
        this.force_tile = true;
        return 'tile';
    }

    /**
     * Whether this window may tile. Being minimized, maximized or fullscreen for now doesn't count.
     *
     * The user's choice wins. Otherwise only normal windows that can be resized, to a size that leaves
     * room for others, that aren't transient or a drop-down terminal, that have a class, and that the
     * floating exceptions don't name, tile.
     */
    tilable(rules: TilingRules): boolean {
        if (this.force_tile) return true;
        if (this.floating) return false;

        const kind = this.kind();

        // Quake-style terminals such as Tilix's quake mode
        if (kind.role === 'quake') return false;

        const { min, max } = kind;

        if (min && max) {
            const allows_resize = max[0] > min[0] && max[1] > min[1];
            if (!allows_resize) return false;
        }

        // Some windows have a very big minimum size, leaving insufficient space for neighbouring
        // windows, such as Steam and Winboat at certain scalings
        if (min) {
            const [width, height] = rules.oversized();
            if ((width > 0 && min[0] > width) || (height > 0 && min[1] > height)) return false;
        }

        let wm_class = kind.wm_class;
        if (wm_class !== null && !wm_class.trim().length) wm_class = kind.name;

        return (
            kind.normal
            && !kind.skips_taskbar
            // Transient windows are most likely dialogs
            && !kind.transient
            // If a window lacks a class, it's probably a web browser dialog
            && wm_class !== null
            && !rules.shall_float(wm_class, kind.title)
        );
    }
}
