import type Mtk from 'gi://Mtk';

import type { WorkspaceID, WindowID } from '../common/ids.js';
import type { Fork } from '../tree/fork.js';
import type { Leaf } from '../tree/leaf.js';
import type { Tiler } from './tiler.js';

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

    /** Where the window was in its tree before it was minimized: a side of a fork, or a tabbed leaf */
    was_attached_to?: [Fork, boolean | Leaf];

    constructor(readonly id: WindowID) {}

    /** Remembers where the window is in its tree, as it leaves it to be minimized. False if it isn't tiled. */
    remember_return(): boolean {
        const leaf = this.leaf;
        const fork = leaf?.parent ?? null;
        if (!leaf || !fork) return false;

        this.was_attached_to = [fork, leaf.tabbed ? leaf : fork.left === leaf];
        return true;
    }

    /**
     * Where the window goes back to as it's unminimized, if that place is still in a tree: a side of
     * the fork, or the tabs of the leaf it was in. Forgets the place either way.
     */
    take_return(): { fork: Fork; left: boolean } | { fork: Fork; tabs: Leaf } | null {
        if (!this.was_attached_to) return null;

        const [fork, at] = this.was_attached_to;
        delete this.was_attached_to;

        if (typeof at === 'boolean') {
            // The fork may have left the tree while the window was minimized
            return fork.detached ? null : { fork, left: at };
        }

        // The stack keeps its leaf when its fork folds into the parent, so it is found by the leaf
        return at.tabbed && at.parent ? { fork: at.parent, tabs: at } : null;
    }

    abstract minimum_size(): [number, number];

    abstract frame(): Mtk.Rectangle;

    abstract move(rect: Mtk.Rectangle): void;

    abstract change_workspace(workspace: WorkspaceID): void;

    abstract has_focus(): boolean;

    abstract kind(): WindowKind;

    /** The user toggles floating: a window that may tile floats, and one that may not is made to tile */
    toggle_floating(was_tilable: boolean, tiler: Tiler) {
        if (was_tilable) {
            this.force_tile = false;
            this.floating = true;
            tiler.untile(this.id);
        } else {
            this.floating = false;
            this.force_tile = true;
            tiler.tile(this.id);
        }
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
