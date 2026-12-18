import type { Misc } from '@girs/gnome-shell';
import type GObject from 'gi://GObject';

import GLib from 'gi://GLib';
import Mtk from 'gi://Mtk';
import { InjectionManager } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { ScreenShield } from 'resource:///org/gnome/shell/ui/screenShield.js';

import type { Migration as _Migration, MonitorInfo } from '../../core/desktop/monitor_changes.js';
import type { Signals } from '../../core/signals.js';
import type { Fork } from '../../core/tree/fork.js';
import type { Ext } from '../../ext.js';

import { monitorID, type MonitorID, type SignalID } from '../../core/common/ids.js';
import { match_monitors, plan_migrations, snapshot_monitors } from '../../core/desktop/monitor_changes.js';
import { MonitorsChanged } from '../../core/events/events.js';
import * as exec from '../common/executor.js';
import { cursor_rect } from '../common/lib.js';

type Migration = _Migration<Fork>;

const { layoutManager } = Main;
const sessionMode = Main.sessionMode as typeof Main.sessionMode & { isLocked?: boolean };
const display = global.display;
const wom = global.workspace_manager;

/** The monitors, and mutter's signals about them and their work areas */
export class GnomeMonitors {
    /** Updates the monitors once the screen is unlocked */
    private readonly injections = new InjectionManager();

    constructor(private readonly ext: Ext) {}

    /** Set when the display configuration has been triggered for execution */
    displays_updating: SignalID | null = null;

    /** The known display configuration, for tracking monitor removals and changes */
    displays: [primaryMonitor: MonitorID, monitors: Map<MonitorID, MonitorInfo>] = [
        monitorID(global.display.get_primary_monitor()),
        new Map<MonitorID, MonitorInfo>(),
    ];

    migration_exec: exec.OnceExecutor<Migration> | null = null;

    /** A display config update is triggered on a workspace addition */
    ignore_display_update: boolean = false;

    workareas_update: SignalID | null = null;

    // Extension methods

    active_monitor(): MonitorID {
        return monitorID(display.get_current_monitor());
    }

    monitor_work_area(monitor: MonitorID): Mtk.Rectangle {
        /**
         * The available space for windows (e.g. excluding taskbars).
         * This may be null during monitor changes.
         */
        const work_area = wom.get_active_workspace().get_work_area_for_monitor(monitor);
        if (work_area) return work_area;

        // If work area was unavailable, fallback to full monitor rect.
        const geometry = display.get_monitor_geometry(monitor);
        if (geometry) return geometry;

        return Mtk.Rectangle.new_empty();
    }

    should_ignore_workspace(monitor: MonitorID): boolean {
        return this.ext.settings.get_workspaces_only_on_primary() && monitor !== global.display.get_primary_monitor();
    }

    update_display_configuration() {
        if (!this.ext.gnome_forest || sessionMode.isLocked) return;

        if (this.ignore_display_update) {
            this.ignore_display_update = false;
            return;
        }

        // Ignore the update if there are no monitors to assign to
        if (layoutManager.monitors.length === 0) return;

        const primary_display = monitorID(global.display.get_primary_monitor());

        const primary_display_ready = (): boolean => {
            const area = global.display.get_monitor_geometry(primary_display);
            const work_area = this.monitor_work_area(primary_display);
            return !(area.width === work_area.width && area.height === work_area.height);
        };

        function displays_ready(): boolean {
            const monitors = global.display.get_n_monitors();
            if (monitors === 0) return false;

            for (let i = 0; i < monitors; i += 1) {
                const display = global.display.get_monitor_geometry(i);
                if (display.width < 1 || display.height < 1) return false;
            }

            return true;
        }

        if (!displays_ready() || !primary_display_ready()) {
            if (this.displays_updating !== null) return;

            if (this.workareas_update !== null) GLib.source_remove(this.workareas_update);
            this.workareas_update = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
                this.ext.gnome_events.register_fn(() => {
                    this.update_display_configuration();
                });

                this.workareas_update = null;
                return GLib.SOURCE_REMOVE;
            });

            return;
        }

        if (this.migration_exec !== null) {
            this.migration_exec.stop();
            this.migration_exec = null;
            this.ignore_display_update = false;
        }

        // Update every tree on each display with the new dimensions
        const update_tiling = () => this.retile_work_areas();

        const apply_migrations = (migrations: Migration[]) => {
            this.migration_exec?.stop();
            this.migration_exec = null;
            const forest = this.ext.gnome_forest?.forest;

            if (migrations.length === 0 || !forest) {
                update_tiling();
                return;
            }

            const runner = (this.migration_exec = new exec.OnceExecutor(migrations));
            runner.start(
                500,
                ({ tree: fork, monitor, workspace, work_area }) => {
                    while (workspace >= wom.get_n_workspaces()) {
                        wom.append_new_workspace(false, global.get_current_time());
                    }

                    if (this.ext.gnome_forest && fork.is_root) {
                        const primary = global.display.get_primary_monitor() === monitor;
                        const area = this.ext.sizes.outer_area(work_area);
                        fork.tree.migrate(this.ext.gnome_layout.layout(), monitor, workspace, primary, area);
                    }

                    return GLib.SOURCE_CONTINUE;
                },
                () => {
                    if (this.migration_exec === runner) this.migration_exec = null;
                    // Appending workspaces sets `ignore_display_update`, which
                    // would otherwise swallow the `workareas-changed` that our
                    // own workspace growth emits.
                    this.ignore_display_update = false;
                    update_tiling();
                },
            );
        };

        const [old_primary, old_displays] = this.displays;

        // Fetch a new list of monitors
        const new_monitors = new Map<MonitorID, MonitorInfo>();

        for (const mon of layoutManager.monitors) {
            const area = new Mtk.Rectangle({ x: mon.x, y: mon.y, width: mon.width, height: mon.height });
            const ws = this.monitor_work_area(monitorID(mon.index));

            new_monitors.set(monitorID(mon.index), { area, ws });
        }

        const changes = match_monitors(old_displays, new_monitors, old_primary, primary_display);
        const trees = Array.from(this.ext.gnome_forest.forest.trees, tree => tree.root);
        const { occupied, movers } = snapshot_monitors(trees, changes, new_monitors, primary_display, monitor =>
            this.should_ignore_workspace(monitor),
        );

        this.displays = [primary_display, new_monitors];

        if (this.displays_updating !== null) {
            GLib.source_remove(this.displays_updating);
            this.displays_updating = null;
        }

        if (this.workareas_update !== null) {
            GLib.source_remove(this.workareas_update);
            this.workareas_update = null;
        }

        if (movers.size === 0) {
            update_tiling();
            return;
        }

        // Delay actions in case of temporary connection loss
        if (this.displays_updating !== null) GLib.source_remove(this.displays_updating);
        this.displays_updating = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
            const migrations = plan_migrations(new_monitors, occupied, movers);
            apply_migrations(migrations);

            this.displays_updating = null;
            return GLib.SOURCE_REMOVE;
        });
    }

    cursor_status(): [Mtk.Rectangle, MonitorID] {
        const cursor = cursor_rect();
        const monitor = monitorID(display.get_monitor_index_for_rect(cursor));
        return [cursor, monitor];
    }

    /** Connects mutter's signals about monitors and their work areas */
    attach(signals: Signals<GObject.Object | Misc.signals.EventEmitter>) {
        this.injections.overrideMethod(ScreenShield.prototype, 'deactivate', originalMethod => {
            return (animate: boolean) => {
                originalMethod.call(Main.screenShield, animate);
                this.update_display_configuration();
            };
        });

        signals.connect_with(display, () =>
            display.connect('workareas-changed', () => {
                this.update_display_configuration();
            }),
        );

        signals.connect_with(this.ext.settings.mutter, mutter =>
            mutter.connect('changed::workspaces-only-on-primary', () => {
                this.ext.gnome_events.register(new MonitorsChanged());
            }),
        );

        signals.connect_with(layoutManager, () =>
            // @ts-expect-error GObject.Object.connect types are borked
            layoutManager.connect('monitors-changed', () => {
                this.ext.gnome_events.register(new MonitorsChanged());
            }),
        );
    }

    /** Fits every tree to its monitor's work area again. */
    retile_work_areas() {
        if (!this.ext.gnome_forest) return;

        for (const { root: f } of this.ext.gnome_forest.forest.trees) {
            const monitor = this.displays[1].has(f.monitor) ? f.monitor : this.displays[0];
            const area = this.monitor_work_area(monitor);

            f.smart_gapped = false;
            f.set_area(area.copy());
            this.ext.gnome_forest.update_tree(f, monitor, this.ext.settings.get_smart_gaps());
        }
    }

    /** Drops the pending display update, migration and work area update */
    detach() {
        this.injections.clear();

        if (this.displays_updating !== null) {
            GLib.source_remove(this.displays_updating);
            this.displays_updating = null;
        }

        this.migration_exec?.stop();
        this.migration_exec = null;

        if (this.workareas_update !== null) {
            GLib.source_remove(this.workareas_update);
            this.workareas_update = null;
        }
    }
}
