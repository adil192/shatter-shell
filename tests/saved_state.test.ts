import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { monitorID, workspaceID } from '../src/core/ids.js';
import {
    type SavedFork,
    type SavedNode,
    type SavedPlace,
    type SavedTree,
    parse_saved_state,
    prune,
    saved_state,
} from '../src/core/saved_state.js';

const monitor = monitorID(0);
const workspace = workspaceID(0);

const win = (window: number): SavedNode => ({ window });

function fork(
    left: SavedNode,
    right: SavedNode | null,
    horizontal = true,
    ratio = 0.5,
    places: SavedPlace[] = [],
): SavedFork {
    return { horizontal, ratio, left, right, places };
}

const tree = (root: SavedFork): SavedTree => ({ monitor, workspace, root });

/** 1 beside a fork of 2 above the stack [3, 4] with 4 active; minimized 5 returns into the stack */
const lower = fork(win(2), { stack: [3, 4], active: 4 }, false, 0.3, [{ window: 5, left: false, stacked: true }]);
const three_way = tree(fork(win(1), { fork: lower }, true, 0.5, [{ window: 6, left: true, stacked: false }]));

const state = (trees: SavedTree[]) => saved_state(trees, [], [], [], [monitor, []]);

describe('parse_saved_state', () => {
    test('reads back what was saved', () => {
        const saved = state([three_way]);
        assert.deepEqual(parse_saved_state(JSON.stringify(saved)), saved);
    });

    test('drops nothing, broken JSON, and states of other versions', () => {
        assert.equal(parse_saved_state(''), null);
        assert.equal(parse_saved_state('{'), null);
        assert.equal(parse_saved_state('null'), null);
        assert.equal(parse_saved_state(JSON.stringify({ ids: [], windows: [] })), null);
        assert.equal(parse_saved_state(JSON.stringify({ ...state([]), version: 0 })), null);
    });
});

describe('prune', () => {
    test('keeps a state whose windows are all there', () => {
        const saved = state([three_way]);
        assert.deepEqual(
            prune(saved, () => true),
            saved,
        );
    });

    test('a fork that lost a branch is replaced by the other branch, and its places go', () => {
        const pruned = prune(state([three_way]), id => id !== 2);
        assert.deepEqual(pruned.trees, [tree({ ...three_way.root, right: { stack: [3, 4], active: 4 } })]);
    });

    test('a root that lost a branch beside a fork is replaced by that fork', () => {
        const pruned = prune(state([three_way]), id => id !== 1);
        assert.deepEqual(pruned.trees, [tree(lower)]);
    });

    test('a root that lost a branch beside a window keeps it on its left', () => {
        const pruned = prune(state([tree(fork(win(1), win(2)))]), id => id !== 1);
        assert.deepEqual(pruned.trees, [tree(fork(win(2), null))]);
    });

    test('a stack keeps the tabs that are left, and picks the first if its active one went', () => {
        const pruned = prune(state([three_way]), id => id !== 4);
        assert.deepEqual(pruned.trees[0]!.root.right, { fork: { ...lower, right: { stack: [3], active: 3 } } });
    });

    test('a tree without windows goes', () => {
        const lone = tree(fork(win(9), null));
        assert.deepEqual(prune(state([three_way, lone]), id => id !== 9).trees, [three_way]);
    });
});
