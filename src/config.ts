import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import { Result, Ok, Err } from './result.js';

const CONF_DIR = GLib.get_user_config_dir() + '/shatter-shell';
const CONF_FILE = CONF_DIR + '/config.json';

interface FloatRule {
    class?: string;
    title?: string;
    disabled?: boolean;
}

export const DEFAULT_FLOAT_RULES: ReadonlyArray<FloatRule> = [
    { class: 'Authy Desktop' },
    { class: 'com.github.amezin.ddterm' },
    { class: 'com.github.donadigo.eddy' },
    { class: 'Conky' },
    { title: 'Discord Updater' },
    { class: 'Enpass', title: 'Enpass Assistant' },
    { class: 'Gjs', title: 'Settings' },
    { class: 'Gnome-initial-setup' },
    { class: 'Gnome-terminal', title: 'Preferences – General' },
    { class: 'Guake' },
    { class: 'Io.elementary.sideload' },
    { title: 'JavaEmbeddedFrame' },
    { class: 'KotatogramDesktop', title: 'Media viewer' },
    { class: 'Mozilla VPN' },
    { class: 'update-manager', title: 'Software Updater' },
    { class: 'Solaar' },
    { class: 'steam', title: '^((?!Steam).)*$' },
    { class: 'steam', title: '^.*(Guard|Login|Sign in).*' },
    { class: 'steam', title: 'Sign in to Steam' },
    { class: 'TelegramDesktop', title: 'Media viewer' },
    { class: 'Zotero', title: 'Quick Format Citation' },
    { class: 'firefox', title: '^(?!.*Mozilla Firefox).*$' },
    { class: 'org.mozilla.firefox', title: 'Picture-in-Picture' },
    { class: 'org.mozilla.firefox', title: 'About Mozilla Firefox' },
    { class: 'gnome-screenshot' },
    { class: 'ibus-.*' },
    { class: 'jetbrains-toolbox' },
    { class: 'jetbrains-webstorm', title: 'Customize WebStorm' },
    { class: 'jetbrains-webstorm', title: 'License Activation' },
    { class: 'jetbrains-webstorm', title: 'Welcome to WebStorm' },
    { class: 'krunner' },
    { class: 'pritunl' },
    { class: 're.sonny.Junction' },
    { class: 'system76-driver' },
    { class: 'tilda' },
    { class: 'zoom' },
    { class: '^.*action=join.*$' },
    { class: 'gjs' },
    { class: 'git-credential-manager' },
    { class: 'xwaylandvideobridge' },
    { class: 'net.sapples.LiveCaptions' },
    { class: 'io.github.bugaevc.wl-clipboard' },
    { class: 'EpicGamesLauncher', title: 'Notifications' },
] as const;

export class Config {
    /** List of windows that should float, regardless of their WM hints */
    float: Array<FloatRule> = [];

    /** Logs window details on focus of window */
    log_on_focus: boolean = false;

    /** Add a floating exception which matches by wm_class */
    add_app_exception(wmclass: string) {
        for (const r of this.float) {
            if (r.class === wmclass && r.title == undefined) return;
        }

        this.float.push({ class: wmclass });
        this.sync_to_disk();
    }

    /** Add a floating exception which matches by wm_title */
    add_window_exception(wmclass: string, title: string) {
        for (const r of this.float) {
            if (r.class === wmclass && r.title === title) return;
        }

        this.float.push({ class: wmclass, title });
        this.sync_to_disk();
    }

    window_shall_float(wclass: string, title: string): boolean {
        for (const rule of this.float.concat(DEFAULT_FLOAT_RULES)) {
            if (rule.class !== undefined && !this.getRegExp(rule.class).test(wclass)) continue;

            if (rule.title !== undefined && !this.getRegExp(rule.title).test(title)) continue;

            return !(rule.disabled ?? false);
        }

        return false;
    }

    async reload() {
        const config = await Config.read_file();
        if (!config.ok) {
            return log(`error loading conf: ${config.why}`);
        }
        this.float = config.value.float;
        this.log_on_focus = config.value.log_on_focus;
    }

    rule_disabled(rule: FloatRule): boolean {
        for (const value of this.float.values()) {
            if ((value.disabled ?? false) && rule.class === value.class && value.title === rule.title) {
                return true;
            }
        }

        return false;
    }

    to_json(): string {
        return JSON.stringify(this, set_to_json, 2);
    }

    toggle_system_exception(wmclass: string | undefined, wmtitle: string | undefined, disabled: boolean) {
        if (disabled) {
            for (const value of DEFAULT_FLOAT_RULES) {
                if (value.class === wmclass && value.title === wmtitle) {
                    value.disabled = disabled;
                    this.float.push(value);
                    this.sync_to_disk();
                    return;
                }
            }
        }

        let index = 0;
        let found = false;
        for (const value of this.float) {
            if (value.class === wmclass && value.title === wmtitle) {
                found = true;
                break;
            }
            index += 1;
        }

        if (found) swap_remove(this.float, index);

        this.sync_to_disk();
    }

    remove_user_exception(wmclass: string | undefined, wmtitle: string | undefined) {
        let index = 0;
        const found = [];
        for (const value of this.float.values()) {
            if (value.class === wmclass && value.title === wmtitle) {
                found.push(index);
            }

            index += 1;
        }

        if (found.length !== 0) {
            for (const idx of found) swap_remove(this.float, idx);

            this.sync_to_disk();
        }
    }

    static from_json(json: string): Config {
        try {
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            return JSON.parse(json) as Config;
        } catch {
            return new Config();
        }
    }

    private static async read_file(): Promise<Result<Config, string>> {
        try {
            const file = Config.gio_file();
            if (!file.ok) return file;

            const buffer = await _read_file(file.value);

            const decoder = new TextDecoder('utf-8');
            const json = decoder.decode(buffer);

            const config = Config.from_json(json);
            return Ok(config);
        } catch (why) {
            return Err(`failed to read shatter-shell config: ${why}`);
        }
    }

    private static gio_file(): Result<Gio.File, string> {
        try {
            const conf = Gio.File.new_for_path(CONF_FILE);

            if (!conf.query_exists(null)) {
                const dir = Gio.File.new_for_path(CONF_DIR);
                if (!dir.query_exists(null) && !dir.make_directory(null)) {
                    return Err('failed to create shatter-shell config directory');
                }

                const example = new Config();
                example.float.push({ class: 'shatter-shell-example', title: 'shatter-shell-example' });

                conf.create(Gio.FileCreateFlags.NONE, null).write_all(JSON.stringify(example, undefined, 2), null);
            }

            return Ok(conf);
        } catch (why) {
            return Err(`Gio.File I/O error: ${why}`);
        }
    }

    private static write(data: string): Result<Gio.File, string> {
        try {
            const file = Config.gio_file();
            if (!file.ok) return file;

            file.value.replace_contents(data, null, false, Gio.FileCreateFlags.NONE, null);

            return Ok(file.value);
        } catch (why) {
            return Err(`failed to write to config: ${why}`);
        }
    }

    sync_to_disk() {
        Config.write(this.to_json());
    }

    #regExpCache = new Map<string, RegExp>();
    getRegExp(pattern: string) {
        let regExp = this.#regExpCache.get(pattern);
        if (!regExp) {
            regExp = new RegExp(pattern, 'i');
            this.#regExpCache.set(pattern, regExp);
        }
        return regExp;
    }
}

function set_to_json<T>(_key: string, value: T | Set<T>): T | T[] {
    if (value instanceof Set) {
        return [...value];
    }
    return value;
}

function swap_remove<T>(array: Array<T>, index: number): T | undefined {
    array[index] = array[array.length - 1]!;
    return array.pop();
}

/**
 * Promisified version of {@link Gio.File.load_contents_async}.
 *
 * GLib normally promisifies this itself, but that isn't available from a gjs dialog module.
 */
function _read_file(file: Gio.File): Promise<Uint8Array> {
    return new Promise<Uint8Array>((resolve, reject) => {
        try {
            file.load_contents_async(null, (_, res) => {
                try {
                    const [, buffer] = file.load_contents_finish(res);
                    resolve(buffer);
                } catch (e) {
                    reject(e);
                }
            });
        } catch (e) {
            reject(e);
        }
    });
}
