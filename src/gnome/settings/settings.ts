import GDesktopEnums from 'gi://GDesktopEnums';
import Gio from 'gi://Gio';

import { type LogLevel } from '../../core/common/log_level.js';
import { get_current_path } from '../../paths.js';

function gio_settings_from_schema(schema: string): Gio.Settings {
    const GioSSS = Gio.SettingsSchemaSource;
    const schemaDir = Gio.File.new_for_path(get_current_path()).get_child('schemas');

    const schemaSource = schemaDir.query_exists(null)
        ? GioSSS.new_from_directory(schemaDir.get_path()!, GioSSS.get_default(), false)
        : GioSSS.get_default();

    const schemaObj = schemaSource?.lookup(schema, true);

    if (!schemaObj) {
        throw new Error(`Schema ${schema} could not be found for Shatter Shell. Please check your installation.`);
    }

    return new Gio.Settings({ settings_schema: schemaObj });
}

export const DEFAULT_HINT_COLOR = 'rgba(53, 132, 228, 1)'; // adwaita blue

export const extSettings = gio_settings_from_schema('org.gnome.shell.extensions.shatter-shell');

// oxfmt-ignore
export class ExtensionSettings {
    readonly ext = extSettings;
    readonly desktop_interface = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
    readonly a11y_interface = new Gio.Settings({ schema_id: 'org.gnome.desktop.a11y.interface' });
    readonly mutter = new Gio.Settings({ schema_id: 'org.gnome.mutter' });

    get_active_hint() { return this.ext.get_boolean('active-hint'); }
    set_active_hint(value: boolean) { this.ext.set_boolean('active-hint', value); }

    /** Border radius for active window hint, in pixels, for GTK windows. GTK windows are typically rounder. */
    get_active_hint_border_radius_gtk() { return this.ext.get_uint('active-hint-border-radius'); }
    set_active_hint_border_radius_gtk(value: number) { this.ext.set_uint('active-hint-border-radius', value); }

    /** Border radius for active window hint, in pixels, for non-GTK windows. GTK windows are typically rounder. */
    get_active_hint_border_radius_non_gtk() { return this.ext.get_uint('active-hint-border-radius-non-gtk'); }
    set_active_hint_border_radius_non_gtk(value: number) { this.ext.set_uint('active-hint-border-radius-non-gtk', value); }

    get_stacking_with_mouse(): boolean { return this.ext.get_boolean('stacking-with-mouse'); }
    set_stacking_with_mouse(value: boolean) { this.ext.set_boolean('stacking-with-mouse', value); }

    get_dissolve_single_window_stacks(): boolean { return this.ext.get_boolean('dissolve-single-window-stacks'); }
    set_dissolve_single_window_stacks(value: boolean) { this.ext.set_boolean('dissolve-single-window-stacks', value); }

    get_column_size() { return this.ext.get_uint('column-size'); }
    set_column_size(value: number) { this.ext.set_uint('column-size', value); }

    get_gap_inner() { return this.ext.get_uint('gap-inner'); }
    set_gap_inner(value: number) { this.ext.set_uint('gap-inner', value); }

    get_gap_outer() { return this.ext.get_uint('gap-outer'); }
    set_gap_outer(value: number) { this.ext.set_uint('gap-outer', value); }

    get_hint_color_rgba() { return this.ext.get_string('hint-color-rgba'); }
    set_hint_color_rgba(value: string) { this.ext.set_string('hint-color-rgba', value); }

    get_row_size() { return this.ext.get_uint('row-size'); }
    set_row_size(value: number) { this.ext.set_uint('row-size', value); }

    get_smart_gaps() { return this.ext.get_boolean('smart-gaps'); }
    set_smart_gaps(value: boolean) { this.ext.set_boolean('smart-gaps', value); }

    get_snap_to_grid() { return this.ext.get_boolean('snap-to-grid'); }
    set_snap_to_grid(value: boolean) { this.ext.set_boolean('snap-to-grid', value); }

    get_size_unit() { return this.ext.get_uint('size-unit'); }
    set_size_unit(value: number) { this.ext.set_uint('size-unit', value); }

    get_tab_bar_gap() { return this.ext.get_uint('tab-bar-gap'); }
    set_tab_bar_gap(value: number) { this.ext.set_uint('tab-bar-gap', value); }

    get_tab_bar_border_radius() { return this.ext.get_uint('tab-bar-border-radius'); }
    set_tab_bar_border_radius(value: number) { this.ext.set_uint('tab-bar-border-radius', value); }

    get_tab_bar_height() { return this.ext.get_uint('tab-bar-height'); }
    set_tab_bar_height(value: number) { this.ext.set_uint('tab-bar-height', value); }

    get_tab_margin_horizontal() { return this.ext.get_uint('tab-margin-horizontal'); }
    set_tab_margin_horizontal(value: number) { this.ext.set_uint('tab-margin-horizontal', value); }

    get_tab_margin_vertical() { return this.ext.get_uint('tab-margin-vertical'); }
    set_tab_margin_vertical(value: number) { this.ext.set_uint('tab-margin-vertical', value); }

    get_tab_border_radius() { return this.ext.get_uint('tab-border-radius'); }
    set_tab_border_radius(value: number) { this.ext.set_uint('tab-border-radius', value); }

    get_tile_by_default() { return this.ext.get_boolean('tile-by-default'); }
    set_tile_by_default(value: boolean) { this.ext.set_boolean('tile-by-default', value); }

    get_untile_reset_windows() { return this.ext.get_boolean('untile-reset-windows'); }
    set_untile_reset_windows(value: boolean) { this.ext.set_boolean('untile-reset-windows', value); }

    // oxlint-disable-next-line typescript/no-unsafe-enum-assignment
    get_animate_windows_enum(): AnimateWindows { return this.ext.get_enum('animate-windows'); }
    set_animate_windows(value: AnimateWindows) { this.ext.set_enum('animate-windows', value); }
    get_animate_windows(): boolean {
        switch (this.get_animate_windows_enum()) {
            case AnimateWindows.SYSTEM:
                const reduced_motion = this.get_reduced_motion();
                return !reduced_motion;
            case AnimateWindows.ON:
                return true;
            case AnimateWindows.OFF:
                return false;
        }
    }

    // oxlint-disable-next-line typescript/no-unsafe-enum-assignment
    get_log_level(): LogLevel { return this.ext.get_uint('log-level'); }
    set_log_level(value: LogLevel) { this.ext.set_uint('log-level', value); }

    get_mouse_cursor_follows_active_window() { return this.ext.get_boolean('mouse-cursor-follows-active-window'); }
    set_mouse_cursor_follows_active_window(value: boolean) { this.ext.set_boolean('mouse-cursor-follows-active-window', value); }

    get_mouse_cursor_focus_location() { return this.ext.get_uint('mouse-cursor-focus-location'); }
    set_mouse_cursor_focus_location(value: number) { this.ext.set_uint('mouse-cursor-focus-location', value); }

    get_max_window_width() { return this.ext.get_uint('max-window-width'); }
    set_max_window_width(value: number) { this.ext.set_uint('max-window-width', value); }

    get_oversized_window_width() { return this.ext.get_uint('oversized-window-width'); }
    set_oversized_window_width(value: number) { this.ext.set_uint('oversized-window-width', value); }

    get_oversized_window_height() { return this.ext.get_uint('oversized-window-height'); }
    set_oversized_window_height(value: number) { this.ext.set_uint('oversized-window-height', value); }

    get_need_overrides_setup() { return this.ext.get_boolean('need-overrides-setup'); }
    set_need_overrides_setup(value: boolean) { this.ext.set_boolean('need-overrides-setup', value); }

    // External

    get_is_dark() {
        // oxlint-disable-next-line typescript/no-unsafe-enum-assignment
        const colorScheme: GDesktopEnums.ColorScheme = this.desktop_interface.get_enum('color-scheme');
        return colorScheme == GDesktopEnums.ColorScheme.PREFER_DARK;
    }

    get_is_high_contrast() { return this.a11y_interface.get_boolean('high-contrast'); }

    get_dynamic_workspaces() { return this.mutter.get_boolean('dynamic-workspaces'); }

    get_workspaces_only_on_primary() { return this.mutter.get_boolean('workspaces-only-on-primary'); }

    get_reduced_motion() {
        try {
            // oxlint-disable-next-line typescript/no-unsafe-enum-assignment
            const reduced_motion: GDesktopEnums.ReducedMotion = this.a11y_interface.get_enum('reduced-motion');
            return reduced_motion == GDesktopEnums.ReducedMotion.REDUCE;
        } catch {
            // reduced-motion was added in GNOME 50
            return false;
        }
    }

    set_edge_tiling(value: boolean) { this.mutter.set_boolean('edge-tiling', value); }
}

export enum AnimateWindows {
    SYSTEM = 0,
    ON = 1,
    OFF = 2,
}
