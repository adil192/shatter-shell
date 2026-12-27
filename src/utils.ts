import Gio from 'gi://Gio';

import { Log } from './log.js';

export function async_process_ipc(argv: Array<string>) {
    const { SubprocessLauncher, SubprocessFlags } = Gio;

    const launcher = new SubprocessLauncher({
        flags: SubprocessFlags.STDIN_PIPE | SubprocessFlags.STDOUT_PIPE,
    });

    let child: Gio.Subprocess;
    try {
        child = launcher.spawnv(argv);
    } catch (why) {
        Log.error(`failed to spawn ${argv}: ${why}`);
        return null;
    }

    const stdin = new Gio.DataOutputStream({
        base_stream: child.get_stdin_pipe()!,
        close_base_stream: true,
    });

    const stdout = new Gio.DataInputStream({
        base_stream: child.get_stdout_pipe()!,
        close_base_stream: true,
    });

    const cancellable = new Gio.Cancellable();
    child.wait_async(null, (source, res) => {
        source?.wait_finish(res);
        cancellable.cancel();
    });

    return { child, stdin, stdout, cancellable };
}

export function map_eq<K, V>(map1: Map<K, V>, map2: Map<K, V>) {
    if (map1.size !== map2.size) {
        return false;
    }

    let cmp;

    for (const [key, val] of map1) {
        cmp = map2.get(key);
        if (cmp !== val || (cmp == undefined && !map2.has(key))) {
            return false;
        }
    }

    return true;
}
