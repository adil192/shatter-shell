import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

const extension_zip = process.env.EXTENSION_ZIP;
const extension_zip_missing = extension_zip ? undefined : 'Provide EXTENSION_ZIP to run integration tests.';

const integration_tests_dir = new URL('../integration-tests/', import.meta.url).pathname;
const integration_test_files = readdirSync(integration_tests_dir).filter(file => file.endsWith('.test.js'));

const schema_dir = join(process.cwd(), 'schemas');
const schema_dir_missing = existsSync(schema_dir) ? undefined : 'Schema dir missing. Incorrect working dir?';

const skip_all = extension_zip_missing || schema_dir_missing;
const one_minute = 60 * 1000;

describe('Integration', { concurrency: false }, () => {
    for (const test_file of integration_test_files) {
        test(test_file, { skip: skip_all, timeout: one_minute }, () => {
            run_integration_test(test_file);
        });
    }
});

async function run_integration_test(test_file: string): Promise<void> {
    const runtime_dir = await mkdtemp(join(tmpdir(), 'shatter-shell-'));
    await chmod(runtime_dir, 0o700);

    try {
        const env = {
            ...process.env,
            GDK_DEBUG: 'no-portals',
            GNOME_SHELL_SESSION_MODE: 'user',
            GSETTINGS_BACKEND: 'memory',
            GSETTINGS_SCHEMA_DIR: schema_dir,
            GSK_RENDERER: 'cairo',
            GTK_A11Y: 'none',
            LIBGL_ALWAYS_SOFTWARE: '1',
            META_DBUS_RUNNER_DISABLE_LOGIND_PASSTHROUGH: '1',
            MESA_SHADER_CACHE_DISABLE: '1',
            SHELL_BACKGROUND_IMAGE: '/usr/share/backgrounds/gnome/adwaita-l.jxl',
            XDG_RUNTIME_DIR: runtime_dir,
        };

        const child = spawn(
            'dbus-run-session',
            [
                '--',
                'gnome-shell-test-tool',
                '--headless',
                '--extension',
                extension_zip!,
                join(integration_tests_dir, test_file),
            ],
            {
                env,
                stdio: ['ignore', 'pipe', 'pipe'],
            },
        );

        let output = '';
        child.stdout.setEncoding('utf8').on('data', data => (output += data));
        child.stderr.setEncoding('utf8').on('data', data => (output += data));

        const exit_code: number | null = (await once(child, 'close'))[0];
        if (exit_code === 0) {
            console.log(
                output
                    .split('\n')
                    .filter(line => line.includes('shatter'))
                    .join('\n'),
            );
        } else {
            console.error(output);
            throw new Error(`Test failed (exit code ${exit_code})`);
        }
    } finally {
        const fuse_unmount = spawn(
            'find',
            [runtime_dir, '-type', 'd', '-name', 'doc', '-prune', '-exec', 'fusermount3', '-uz', '{}', ';'],
            { stdio: 'ignore' },
        );
        await once(fuse_unmount, 'close');
        await rm(runtime_dir, { recursive: true, force: true });
    }
}
