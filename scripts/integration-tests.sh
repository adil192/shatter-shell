#!/bin/bash
# This script is run with `make integration`.
set -e

if ! command -v gnome-shell-test-tool >/dev/null; then
    echo 'You are missing gnome-shell-test-tool. This is typically built into the gnome-shell package for GNOME 50+.'
    exit 1
fi

ZIP_FILE=$1
if [ ! -f "${ZIP_FILE}" ]; then
    echo 'Usage: ./scripts/integration-tests.sh path/to/shatter-shell.zip'
    exit 1
fi
shift

echo Transpiling tests...
npx tsc -p integration-tests

echo Compiling schemas...
SCHEMA_DIR="$PWD/schemas"
glib-compile-schemas --strict "$SCHEMA_DIR"

if (( $# )); then
    TESTS=("$@")
else
    TESTS=(integration-tests/target/*.test.js)
fi
TOTAL=${#TESTS[@]}

echo "Running ${TOTAL} tests..."
for i in "${!TESTS[@]}"; do
    testjs="${TESTS[$i]}"
    echo "[$((i + 1))/$TOTAL] Running ${testjs}..."

    (
        RUNTIME_DIR=$(mktemp -d)
        chmod 700 "$RUNTIME_DIR"
        LOG=$(mktemp)

        # shellcheck disable=SC2329
        cleanup() {
            find "$RUNTIME_DIR" -type d -name doc -prune -exec fusermount3 -uz {} \; 2>/dev/null || true
            rm -rf "$RUNTIME_DIR"
            rm -f "$LOG"
        }
        trap cleanup EXIT

        if env \
            XDG_RUNTIME_DIR="$RUNTIME_DIR" \
            GTK_A11Y=none \
            META_DBUS_RUNNER_DISABLE_LOGIND_PASSTHROUGH=1 \
            MESA_SHADER_CACHE_DISABLE=1 \
            SHELL_BACKGROUND_IMAGE=/usr/share/backgrounds/gnome/adwaita-l.jxl \
            GDK_DEBUG="${GDK_DEBUG:-no-portals}" \
            GSETTINGS_SCHEMA_DIR="${SCHEMA_DIR}" \
            GSETTINGS_BACKEND=memory \
            GNOME_SHELL_SESSION_MODE="user" \
            GSK_RENDERER=cairo \
            LIBGL_ALWAYS_SOFTWARE=1 \
            timeout 1m \
            dbus-run-session -- \
                gnome-shell-test-tool \
                    --headless \
                    --extension "${ZIP_FILE}" \
                    "$testjs" \
            >"$LOG" 2>&1
        then
            # Only print shatter-shell output
            grep 'shatter' "$LOG" || true
        else
            STATUS=$?

            # Print full output
            cat "$LOG" || true
            exit "$STATUS"
        fi
    )
done
