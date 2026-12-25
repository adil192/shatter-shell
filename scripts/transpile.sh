#!/bin/bash
set -e

use_tsc() {
    if command -v tsc >/dev/null 2>&1; then
        tsc
    else
        npx tsc
    fi
}
use_sass() {
    if command -v sass >/dev/null 2>&1; then
        sass "$@"
    else
        npx sass "$@"
    fi
}

# We no longer call `glib-compile-schemas`. This flag now controls whether the .gschemas.xml file is included in _build.
[ "$COMPILE_SCHEMAS" == "true" ] || [ "$COMPILE_SCHEMAS" == "false" ] || (echo "Invalid COMPILE_SCHEMAS=$COMPILE_SCHEMAS"; exit 1)

echo Compiling into target/...
use_tsc
use_sass --no-source-map \
    light.scss:target/light.css \
    light-hc.scss:target/light-hc.css \
    dark.scss:target/dark.css \
    dark-hc.scss:target/dark-hc.css
for po in po/*.po; do
    if [ -f "$po" ]; then
        locale=${po#po/}
        locale=${locale%.po}
        mo="target/locale/$locale/LC_MESSAGES/shatter-shell@adilhanney.com.mo"

        mkdir -p "$(dirname "$mo")"
        msgfmt -o "$mo" "$po"
    fi
done

echo Packing into _build/...
rm -rf _build && mkdir _build
cp -R metadata.json icons README.md target/* _build/
install -Dm644 keybinding-overrides/*.gschema.override -t _build/keybinding-overrides/
[ "$COMPILE_SCHEMAS" == "true" ] && install -D schemas/org.gnome.shell.extensions.shatter-shell.gschema.xml -t _build/schemas/
find _build -name "*.tsbuildinfo" -delete
find _build -name "*.d.ts" -delete
