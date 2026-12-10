import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { Ext } from './ext.js';
import { Log } from './gnome/common/log.js';
import { restore_state, save_state, type SavedStateJson } from './gnome/common/saved_state.js';
import * as PanelSettings from './gnome/controls/panel_settings.js';
import * as Config from './gnome/settings/config.js';

const { panel } = Main;
const sessionMode = Main.sessionMode as typeof Main.sessionMode & { isLocked?: boolean };

export default class ShatterShellExtension extends Extension {
    declare _disabled: boolean;
    declare ext?: Ext;
    declare indicator?: PanelSettings.Indicator;

    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    override async enable() {
        this._disabled = false;

        const settings = this.getSettings();
        Log.settings = settings;
        Log.info('enable');

        const config = new Config.Config();
        await config.reload();

        // If `disable` got called while awaiting config, exit early.
        if (this._disabled) return;

        let json: SavedStateJson | undefined;
        try {
            const json_string = settings.get_string('ext-saved-state');
            if (json_string) {
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion
                json = JSON.parse(json_string) as SavedStateJson;
            }
            settings.set_string('ext-saved-state', '');
        } catch (error) {
            if (error instanceof Error) Log.debug(error.message);
            Log.debug('Failed to get saved state json from gsettings');
        }

        let ext = new Ext(this, config);
        if (json && !restore_state(ext, json)) {
            ext.destroy();
            ext = new Ext(this, config);
        }
        this.ext = ext;

        ext.initialize();

        this.indicator = new PanelSettings.Indicator(ext);
        panel.addToStatusArea('shatter-shell', this.indicator.button);
    }

    override disable() {
        this._disabled = true;
        Log.info('disable');

        const ext = this.ext;
        if (ext) {
            // Extensions get disabled on lock. Save state to restore when unlocked.
            if (sessionMode.isLocked) {
                try {
                    const json = JSON.stringify(save_state(ext));
                    ext.settings.ext.set_string('ext-saved-state', json);
                    Log.debug('Saved Ext state successfully');
                } catch (error) {
                    if (error instanceof Error) Log.debug(error.message);
                    Log.debug('Failed to save Ext state');
                    ext.settings.ext.set_string('ext-saved-state', '');
                }
            } else {
                ext.settings.ext.set_string('ext-saved-state', '');
            }

            ext.destroy();
            this.ext = undefined;
        }

        this.indicator?.destroy();
        this.indicator = undefined;

        Log.settings = null;
    }
}
