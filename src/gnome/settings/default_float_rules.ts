/** The windows that float unless the user says otherwise, as they don't work well tiled */

export interface FloatRule {
    class?: string;
    title?: string;
    disabled?: boolean;
}

export const DEFAULT_FLOAT_RULES: Array<FloatRule> = [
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
] as const;
