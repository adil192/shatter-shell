import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { FocusHistory } from '../src/core/focus_history.js';
import { windowID, workspaceID } from '../src/core/ids.js';

/** A history where 1 and then 2 were focused on workspace 0 */
function one_then_two() {
    const history = new FocusHistory();
    history.focused(windowID(1), workspaceID(0));
    history.focused(windowID(2), workspaceID(0));
    return history;
}

describe('FocusHistory', () => {
    test('starts empty', () => {
        const history = new FocusHistory();
        assert.equal(history.current, null);
        assert.equal(history.previous, null);
        assert.deepEqual(history.recent(), []);
        assert.equal(history.previous_to(windowID(1)), null);
        assert.equal(history.last_on(workspaceID(0)), null);
    });

    test('focusing a window makes the current one previous', () => {
        const history = one_then_two();
        history.focused(windowID(3), workspaceID(0));
        assert.equal(history.current, 3);
        assert.equal(history.previous, 2);
    });

    test('focusing the current window again leaves the order unchanged, but records its workspace', () => {
        const history = one_then_two();
        history.focused(windowID(2), workspaceID(1));
        assert.equal(history.current, 2);
        assert.equal(history.previous, 1);
        assert.equal(history.last_on(workspaceID(1)), 2);
    });

    test('is_current', () => {
        const history = one_then_two();
        assert.equal(history.is_current(windowID(2)), true);
        assert.equal(history.is_current(windowID(1)), false);
        assert.equal(new FocusHistory().is_current(windowID(1)), false);
    });

    test('remembers the last window focused on each workspace', () => {
        const history = new FocusHistory();
        history.focused(windowID(1), workspaceID(0));
        history.focused(windowID(2), workspaceID(1));
        history.focused(windowID(3), workspaceID(0));
        assert.equal(history.last_on(workspaceID(0)), 3);
        assert.equal(history.last_on(workspaceID(1)), 2);
        assert.equal(history.last_on(workspaceID(2)), null);
    });

    test('forgetting the current window makes the previous one current', () => {
        const history = one_then_two();
        history.forget(windowID(2));
        assert.equal(history.current, 1);
        assert.equal(history.previous, null);
    });

    test('forgetting the previous window keeps the current one', () => {
        const history = one_then_two();
        history.forget(windowID(1));
        assert.equal(history.current, 2);
        assert.equal(history.previous, null);
    });

    test('forgetting a window forgets it on every workspace', () => {
        const history = new FocusHistory();
        history.focused(windowID(1), workspaceID(0));
        history.focused(windowID(2), workspaceID(1));
        history.focused(windowID(1), workspaceID(2));
        history.forget(windowID(1));
        assert.equal(history.last_on(workspaceID(0)), null);
        assert.equal(history.last_on(workspaceID(1)), 2);
        assert.equal(history.last_on(workspaceID(2)), null);
    });

    test('forgetting an unknown window changes nothing', () => {
        const history = one_then_two();
        history.forget(windowID(3));
        assert.equal(history.current, 2);
        assert.equal(history.previous, 1);
    });

    test('restart_from leaves only that window', () => {
        const history = one_then_two();
        history.restart_from(windowID(3));
        assert.equal(history.current, 3);
        assert.equal(history.previous, null);
    });

    test('clear forgets the current and previous windows', () => {
        const history = one_then_two();
        history.clear();
        assert.deepEqual(history.recent(), []);
    });

    test('recent lists the most recent first', () => {
        assert.deepEqual(one_then_two().recent(), [2, 1]);
    });

    test('previous_to skips the given window', () => {
        const history = one_then_two();
        assert.equal(history.previous_to(windowID(2)), 1);
        assert.equal(history.previous_to(windowID(1)), 2);
        assert.equal(history.previous_to(windowID(3)), 2);
    });

    test('previous_to is null when the only window is the given one', () => {
        const history = new FocusHistory();
        history.focused(windowID(1), workspaceID(0));
        assert.equal(history.previous_to(windowID(1)), null);
    });
});
