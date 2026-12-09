import Mtk from 'gi://Mtk';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ShatterWindow } from '../src/core/shatter_window.js';
import type { MoveBy } from '../src/core/tree/forest.js';
import type { Fork } from '../src/core/tree/fork.js';
import type { Layout } from '../src/core/tree/layout.js';
import type { Leaf } from '../src/core/tree/leaf.js';
import type { TabBar } from '../src/core/tree/tab_bar.js';
import type { Workspace } from '../src/core/tree/workspace_list.js';

import { Side } from '../src/core/geom.js';
import { monitorID, workspaceID } from '../src/core/ids.js';
import { LayoutSizes } from '../src/core/layout_sizes.js';
import { Drop, type DropPort } from '../src/core/tree/drop.js';
import { Forest } from '../src/core/tree/forest.js';
import { Orientation } from '../src/core/tree/orientation.js';
import { Direction, direction_of, orientation_of, should_swap } from '../src/core/tree/placement.js';

const AUTO = { auto: 0 } as const;
const PLACE: MonitorWorkspaceID = [monitorID(0), workspaceID(0)];
const LEFT = { side: Side.LEFT };
const RIGHT = { side: Side.RIGHT };

describe('orientation_of', () => {
    test('a window goes beside another left or right of it, else above or below', () => {
        assert.equal(orientation_of(Side.LEFT), Orientation.HORIZONTAL);
        assert.equal(orientation_of(Side.RIGHT), Orientation.HORIZONTAL);
        assert.equal(orientation_of(Side.TOP), Orientation.VERTICAL);
        assert.equal(orientation_of(Side.BOTTOM), Orientation.VERTICAL);
    });
});

describe('direction_of and should_swap', () => {
    test('a side says in which direction the window goes', () => {
        assert.equal(direction_of(Side.LEFT), Direction.Left);
        assert.equal(direction_of(Side.RIGHT), Direction.Right);
        assert.equal(direction_of(Side.TOP), Direction.Up);
        assert.equal(direction_of(Side.BOTTOM), Direction.Down);
    });

    test('a fork swaps when the leaf is on the other side than the direction', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        const [left, right] = [made.win(1).leaf!, made.win(2).leaf!];
        assert.equal(should_swap(made.root, left, Direction.Right), true);
        assert.equal(should_swap(made.root, left, Direction.Down), true);
        assert.equal(should_swap(made.root, left, Direction.Left), false);
        assert.equal(should_swap(made.root, right, Direction.Left), true);
        assert.equal(should_swap(made.root, right, Direction.Up), true);
        assert.equal(should_swap(made.root, right, Direction.Down), false);
    });
});

const workspace = (): Workspace => ({
    index: () => {
        throw new Error('core asked a workspace for its index');
    },
});

class FakeTabBar implements TabBar {
    redraw() {}
    destroy() {}
}

type Call =
    | ['moved', number]
    | ['move', number, number, MoveBy]
    | ['create_stack', number]
    | ['leave_stack', number, Direction]
    | ['beside_stack', number, number, Direction]
    | ['into_tree', number, MonitorWorkspaceID];

const layout: Layout = { gap_inner: 0, gap_inner_half: 0, tab_height: () => 0, manually_moved: () => false };

class RecordingPort implements DropPort {
    calls: Array<Call> = [];
    move(window: ShatterWindow, target: ShatterWindow, move_by: MoveBy) {
        this.calls.push(['move', window.id, target.id, move_by]);
    }
    create_stack(target: ShatterWindow) {
        this.calls.push(['create_stack', target.id]);
    }
    leave_stack(window: ShatterWindow, direction: Direction) {
        this.calls.push(['leave_stack', window.id, direction]);
    }
    beside_stack(window: ShatterWindow, target: ShatterWindow, direction: Direction) {
        this.calls.push(['beside_stack', window.id, target.id, direction]);
    }
    into_tree(window: ShatterWindow, place: MonitorWorkspaceID) {
        this.calls.push(['into_tree', window.id, place]);
    }
}

function dropping() {
    const workspaces: Array<Workspace> = [workspace(), workspace()];
    const forest = new Forest<FakeTabBar>(
        {
            index_of: w => workspaceID(workspaces.indexOf(w)),
            at: i => workspaces[i] ?? null,
            active: () => workspaces[0]!,
        },
        new LayoutSizes(1),
        { warn: () => {}, error: () => {} },
    );
    const port = new RecordingPort();
    const all = new Map<number, ShatterWindow>();
    for (let id = 1; id <= 6; id++) {
        const frame = Mtk.Rectangle.new(id * 200, 0, 100, 100);
        all.set(id, {
            id,
            leaf: null,
            minimum_size: () => [0, 0],
            frame: () => frame.copy(),
            move: () => port.calls.push(['moved', id]),
            change_workspace: () => {},
            has_focus: () => false,
        });
    }
    const win = (id: number) => all.get(id)!;
    const root = forest.add_tree(win(1), Mtk.Rectangle.new(0, 0, 1000, 500), [monitorID(0), workspaceID(0)], true).root;

    const stack = (id: number): Leaf => {
        const leaf = win(id).leaf!;
        const bar = new FakeTabBar();
        leaf.create_tab_bar(() => bar);
        leaf.idx = forest.stacks.insert(bar);
        return leaf;
    };

    const drop = new Drop(port);
    const onto = (
        window: number,
        target: number,
        side: 'left' | 'right' | 'top' | 'center',
        area = win(target).frame(),
    ) => {
        const pointer: Record<typeof side, [number, number]> = {
            left: [area.x + 1, area.y + area.height / 2],
            right: [area.x + area.width - 1, area.y + area.height / 2],
            top: [area.x + area.width / 2, area.y + 1],
            center: [area.x + area.width / 2, area.y + area.height / 2],
        };
        drop.onto(layout, win(window), win(target), pointer[side], true);
        return port.calls;
    };

    const land = (
        window: number,
        pointer: [number, number],
        under: Array<number>,
        { has_tree = true, on_different_monitor = false } = {},
    ) => {
        const landing = {
            pointer,
            pointer_place: PLACE,
            under_pointer: under.map(win),
            has_tree,
            on_different_monitor,
        };
        drop.land(layout, win(window), landing, true);
        return port.calls;
    };

    return { forest, root, win, stack, onto, land, port };
}

const unstacked_id = (fork: Fork, side: 'left' | 'right') => {
    const branch = fork[side];
    return branch?.is_leaf() && !branch.inner.tabbed ? branch.inner.active.id : null;
};

describe('Drop', () => {
    test('into a stack: retile if it is its own, else stack with the target', () => {
        const own = dropping();
        own.stack(1);
        own.forest.attach_window(own.win(1), own.win(2), AUTO, true);
        assert.deepEqual(own.onto(1, 2, 'center'), [
            ['moved', 1],
            ['moved', 2],
        ]);

        const other = dropping();
        other.forest.attach_window(other.win(1), other.win(2), AUTO, false);
        other.forest.attach_window(other.win(2), other.win(3), AUTO, false);
        assert.deepEqual(other.onto(1, 3, 'center'), [
            ['create_stack', 3],
            ['move', 1, 3, AUTO],
        ]);
    });

    test('into a stack that is there already, it only joins it', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.forest.attach_window(made.win(2), made.win(3), AUTO, false);
        made.stack(3);
        assert.deepEqual(made.onto(1, 3, 'center'), [['move', 1, 3, AUTO]]);
    });

    test('beside a window in its own stack, it leaves the stack in that direction', () => {
        const made = dropping();
        made.stack(1);
        made.forest.attach_window(made.win(1), made.win(2), AUTO, true);
        made.forest.attach_fork(made.root, made.win(3), false);
        assert.deepEqual(made.onto(1, 2, 'right'), [['leave_stack', 1, Direction.Right]]);
    });

    test('beside a window in another stack, it goes next to the stack, or swaps with it as its sibling', () => {
        const apart = dropping();
        apart.stack(1);
        apart.forest.attach_window(apart.win(1), apart.win(2), AUTO, true);
        apart.forest.attach_fork(apart.root, apart.win(3), false);
        apart.forest.attach_window(apart.win(3), apart.win(4), AUTO, false);
        assert.deepEqual(apart.onto(3, 2, 'right'), [['beside_stack', 3, 2, Direction.Right]]);

        const sibling = dropping();
        sibling.stack(1);
        sibling.forest.attach_window(sibling.win(1), sibling.win(2), AUTO, true);
        sibling.forest.attach_fork(sibling.root, sibling.win(3), false);
        assert.deepEqual(sibling.onto(3, 2, 'left', sibling.root.area), [
            ['moved', 3],
            ['moved', 1],
            ['moved', 2],
        ]);
        assert.equal(unstacked_id(sibling.root, 'left'), 3);

        const stacked = dropping();
        stacked.stack(1);
        stacked.forest.attach_window(stacked.win(1), stacked.win(2), AUTO, true);
        stacked.forest.attach_fork(stacked.root, stacked.win(3), false);
        stacked.stack(3);
        stacked.forest.attach_window(stacked.win(3), stacked.win(4), AUTO, true);
        assert.deepEqual(stacked.onto(3, 2, 'right'), [['beside_stack', 3, 2, Direction.Right]]);
    });

    test('beside its sibling, a window that is not stacked swaps with it', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        assert.deepEqual(made.onto(2, 1, 'top', made.root.area), [
            ['moved', 2],
            ['moved', 1],
        ]);
        assert.equal(made.root.orientation, Orientation.VERTICAL);
        assert.equal(unstacked_id(made.root, 'left'), 2);
    });

    test('beside the lone window of a tree, it joins and turns to that side', () => {
        const made = dropping();
        assert.deepEqual(made.onto(5, 1, 'right'), [
            ['move', 5, 1, RIGHT],
            ['moved', 1],
        ]);
    });

    test('otherwise it goes beside the target on that side', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.forest.attach_window(made.win(2), made.win(3), AUTO, false);
        assert.deepEqual(made.onto(1, 3, 'left'), [['move', 1, 3, LEFT]]);

        const stacked = dropping();
        stacked.stack(1);
        stacked.forest.attach_window(stacked.win(1), stacked.win(2), AUTO, true);
        stacked.forest.attach_fork(stacked.root, stacked.win(3), false);
        assert.deepEqual(stacked.onto(1, 3, 'left'), [['move', 1, 3, LEFT]]);
    });
});

describe('Drop.land', () => {
    test('let go on a different monitor, it goes into the tree there', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        assert.deepEqual(made.land(2, [50, 50], [1], { on_different_monitor: true }), [['into_tree', 2, PLACE]]);
    });

    test('on a different monitor but let go over itself, it is dropped as if it were not', () => {
        const away = dropping();
        away.forest.attach_window(away.win(1), away.win(2), AUTO, false);
        const stayed = dropping();
        stayed.forest.attach_window(stayed.win(1), stayed.win(2), AUTO, false);
        assert.deepEqual(away.land(2, [450, 50], [2], { on_different_monitor: true }), stayed.land(2, [450, 50], [2]));
        assert.deepEqual(away.port.calls, [
            ['moved', 2],
            ['moved', 1],
        ]);
    });

    test('a window outside the trees is left alone', () => {
        assert.deepEqual(dropping().land(5, [250, 50], [1]), []);
    });

    test('with no tree there, it goes into a tree made there', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        assert.deepEqual(made.land(2, [250, 50], [1], { has_tree: false }), [['into_tree', 2, PLACE]]);
    });

    test('over other windows, it is dropped onto the topmost tiled one', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.forest.attach_window(made.win(2), made.win(3), AUTO, false);
        assert.deepEqual(made.land(1, [601, 50], [1, 5, 3, 2]), [['move', 1, 3, LEFT]]);
    });

    test('over no other window, it is dropped onto its sibling', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        assert.deepEqual(made.land(2, [500, 1], []), [
            ['moved', 2],
            ['moved', 1],
        ]);
        assert.equal(made.root.orientation, Orientation.VERTICAL);
    });

    test('over no other window and with no window as its sibling, it lays out its tree and goes into the tree there', () => {
        const made = dropping();
        made.forest.attach_window(made.win(1), made.win(2), AUTO, false);
        made.forest.attach_window(made.win(2), made.win(3), AUTO, false);
        assert.deepEqual(made.land(1, [50, 450], []), [
            ['moved', 1],
            ['moved', 2],
            ['moved', 3],
            ['into_tree', 1, PLACE],
        ]);
    });
});
