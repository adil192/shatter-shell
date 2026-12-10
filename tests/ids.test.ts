import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { monitorID, workspaceID } from '../src/core/common/ids.js';

describe('ids', () => {
    test('keep mutter indices, including -1 for none', () => {
        for (const index of [0, 1, 7, -1]) {
            assert.equal(monitorID(index), index);
            assert.equal(workspaceID(index), index);
        }
    });

    test('refuse what is not an index', () => {
        for (const value of [Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
            assert.throws(() => monitorID(value), RangeError);
            assert.throws(() => workspaceID(value), RangeError);
        }
    });
});
