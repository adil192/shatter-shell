# Testing

This document provides a guideline for testing and verifying the expected behaviors of the project. When a patch is ready for testing, the checklists may be copied and marked as they are proven to be working.

## Logs

To begin watching logs, open a terminal with the following command:

```
journalctl -o cat -n 0 -f "$(which gnome-shell)" | grep -v warning
```

Note that because the logs are from GNOME Shell, there will be messages from all installed extensions, and GNOME Shell itself. Shatter Shell is fairly chatty though, so the majority of the logs should be from Shatter Shell. Shatter Shell logs are usually prepended with `shatter-shell:`, but sometimes GNOME has internal errors and warnings surrounding those logs that could be useful for pointing to an issue that we can resolve in Shatter Shell.

## Checklists

Tasks for a tester to verify when approving a patch. Use complex window layouts and at least two displays. Turn on active hint during testing.

## With tiling enabled

### Tiling

- [ ] Super direction keys changes focus in the correct direction
- [ ] Windows moved with the keyboard tile into place
- [ ] Windows moved with the mouse tile into place
- [ ] A window with a minimum size larger than its initial tile gets more space from adjacent tiles when possible, without pushing windows offscreen
- [ ] Tiled windows smoothly transition their position and size when the layout changes, including during rapid successive changes
- [ ] Windows swap with the keyboard (test with different size windows)
- [ ] Windows can be resized with the keyboard (Test resizing four windows above, below, right, and left to ensure shortcut consistency)
- [ ] Windows can be resized with the mouse
- [ ] Minimizing a window detaches it from the tree and re-tiles remaining windows
- [ ] Unminimizing a window re-tiles the window
- [ ] Maximizing with the keyboard (`Super` `M`) covers tiled windows
- [ ] Unmaximizing with keyboard (`Super` `M`) re-tiles into place
- [ ] Maximizing with the mouse covers tiled windows
- [ ] Unmaximizing with mouse re-tiles into place
- [ ] Full-screening removes the active hint and full-screens on one display
- [ ] Unfull-screening adds the active hint and re-tiles into place
- [ ] Maximizing a YouTube video fills the screen and unmaximizing retiles the browser in place
- [ ] VIM shortcuts work as direction keys
- [ ] `Super` `O` changes window orientation
- [ ] `Super` `G` floats and then re-tiles a window
- [ ] Float a window with `Super` `G`. It should be movable and resizeable in window management mode with keyboard keys
- [ ] `Super` `Q` Closes a window
- [ ] Turn off auto-tiling. New windows launch floating.
- [ ] Turn on auto-tiling. Windows automatically tile.
- [ ] Disabling and enabling auto-tiling correctly handles minimized, maximized, fullscreen, floating, and non-floating windows (This test needs a better definition, steps, or to be separated out.)

### Stacking

- [ ] Windows can be moved into a stack.
- [ ] Windows can be moved out of a stack.
- [ ] Windows inside and outside of a stack can be swapped multiple times and in both directions.
- [ ] Closing the active tab returns to the tab that was active before it.
- [ ] Swapping the active tab with a window outside the stack makes that window the active tab.
- [ ] Moving a tab left or right with the keyboard keeps it active, and moving it past either end takes it out of the stack.
- [ ] Moving the last window out of a stack works as expected.
- [ ] A stack dissolves into a plain window when closing, moving or dragging away its second-last window, and focus stays on the remaining window after a close.
- [ ] With "Auto-dissolve stacks with a single window" disabled, a stack keeps its tab bar when only one window is left in it, and closing a window in it focuses the remaining one.
- [ ] Toggling stacking on a lone window still gives it a tab bar, so that other windows can be moved into it.
- [ ] Minimizing one of two stacked windows keeps the stack, and restoring it puts it back as a tab.
- [ ] A middle click on a tab closes its window, and a left click still activates it.
- [ ] Dragging a tab along its tab bar moves it to another place in the stack, and the windows keep that order.
- [ ] Dragging a tab up or down off its tab bar drags its window, which is then dropped like a window dragged by its title bar.
- [ ] Inserting a workspace before a stack (at the start with the move-to-workspace shortcut, or anywhere by dragging to a gap in the overview) keeps its tabs, the surrounding split layout, and any minimized windows minimized.
- [ ] After inserting a workspace, the tab bar shows on the workspace that the stack moved to and not on the new one, and moving or closing tabs there still works.
- [ ] Using the move-to-workspace shortcut on a tab on the first workspace moves only that tab to the new workspace.
- [ ] Quickly switching tabs and then closing or moving one never leaves a window that only appears in the overview and workspace animations.
- [ ] Moving the last window off a workspace never leaves another workspace's window drawn on the current one, where it can be seen but not used. Check by entering an empty workspace afterwards.
- [ ] After removing or inserting a workspace before a stack, switching to the stack's workspace shows only its active tab, and the tab bar only shows there.
- [ ] Stacks can be resized with the keyboard.
- [ ] Stacks can be resized with the mouse.
- [ ] Only the tab bar of the stack with the focused window looks focused.
- [ ] Changing the tab bar height and gap in the preferences, or the corner radii and tab margins with gsettings, updates existing stacks immediately.
- [ ] Changing the size unit with gsettings resizes the gaps and the tab bars immediately.
- [ ] By default, the tab bar's corners match those of libadwaita windows (15 pixels), and the tabs' corners are 12 pixels, whatever the size unit.
- [ ] With no top and bottom margin, tabs fill the height of the tab bar. With a margin, they're centered.
- [ ] The space between two tabs is the same as the space at either end of the tab bar.
- [ ] Lock and unlock the screen-- stacks should still exist and windows should not have moved.
- [ ] Full-screen an application within the stack, then quit the application-- the remaining tabs should be visible.

### Workspaces

- [ ] Removing a workspace in the middle, and reordering workspaces by dragging them in the overview, keeps the windows of every other workspace tiled together, and new windows on any of them tile with that workspace's windows. Check with static workspaces too.
- [ ] Windows can be moved to another workspace with the keyboard
- [ ] Windows can be moved to another workspace with the mouse
- [ ] Windows can be moved to workspaces between existing workspaces
- [ ] Moving windows to another workspace re-tiled the previous and new workspace
- [ ] Active hint is present on the new workspace and once the window is returned to its previous workspace
- [ ] Floating windows move across workspaces
- [ ] Remove windows from the 2nd worspace in a 3 workspace setup. The 3rd workspace becomes the 2nd workspace, and tiling is unaffected by the move.

### Displays

- [ ] Windows move across displays in adjustment mode with direction keys
- [ ] Windows move across displays with the mouse
- [ ] A tiled window that is maximized and then moved to another display leaves its tiling there, and a floating window dropped on another display stays floating.
- [ ] Dragging a window onto another tiled window, after removing or reordering workspaces, still tiles it with the window under the pointer.
- [ ] Changing the primary display moves the top bar. Window heights adjust on all monitors for the new position.
- [ ] Unplug a display - windows from the display retile on a new workspace on the remaining display
- [ ] Plug an additional display into a laptop - windows and workspaces don't changes
- [ ] NOTE: Add vertical monitor layout test

#### Display Re-layout

Unplugging a display must re-home each tiling tree onto the remaining display while keeping its
layout: the same splits, orientations, ratios, and window order.
Only its monitor, workspace, and area may change.

- [ ] 2 monitors, 4 workspaces each, a distinct tree shape per workspace. Unplug one display. The
      surviving display ends up with 8 workspaces and every tree keeps its original split ratios,
      orientations, and window order. The unplugged display's workspaces land as 4-7, in order.
- [ ] 2 monitors, one tree each. Unplug one display.
      The remaining monitor gets two workspaces, one for each tree.
- [ ] Unplug the primary display. The top bar moves and the layout is still intact. Windows from the
      old primary should not jump to a different relative position.
- [ ] Re-plug a display that was just unplugged within 2 seconds.
      Recovery is symmetric and no tree is orphaned.
- [ ] Unplug two of three displays at once. All surviving trees keep their shapes and order.
- [ ] Rearrange monitors (change which is left/right) without unplugging. Nothing moves between
      workspaces and no tree is disturbed.
- [ ] Change a monitor's resolution. Trees re-area but keep their splits, and no workspace is added.
- [ ] Unplug a display that has no tiled windows on it. Nothing else is disturbed.
- [ ] With `workspaces-only-on-primary` enabled, unplug a display.
      All trees remain, with orphaned trees moved onto distinct free workspaces on the primary monitor.
- [ ] Unplug a display while a window is floating. The floating window is unaffected and does not
      consume a workspace slot.
- [ ] Unplug a display during the ~2s debounce window, then plug it back. The layout settles
      correctly and no duplicate workspaces appear.
- [ ] Unplug a display during an active drag/resize. The operation completes and the layout is
      preserved.
- [ ] After any unplug, switching to each migrated workspace shows a fully tiled tree. No workspace
      is left empty or half-tiled.

### Floating Exceptions

- [ ] Add a window to floating exceptions-- it should float immediately.
- [ ] Close and re-open the window-- it should float when opened.
- [ ] Add an app to floating exceptions-- it should float immediately.
- [ ] Close and re-open the app-- it should float when opened.

## With Tiling Disabled

### Tiling

- [ ] Super direction keys changes focus in the correct direction
- [ ] Windows can be moved with the keyboard
- [ ] Windows can be moved with the mouse
- [ ] Windows swap with the keyboard (test with different size windows)
- [ ] Windows can be resized with the keyboard
- [ ] Windows can be resized with the mouse
- [ ] Windows can be half-tiled left and right with `Ctrl``Super``left`/`right`

### Displays

- [ ] Windows move across displays in adjustment mode with directions keys
- [ ] Windows move across displays with the mouse

### Miscellaneous

- [ ] Close all windows-- no icons should be active in the GNOME launcher.
- [ ] Open a window, enable tiling, stack the window, move to a different workspace, and disable tiling. The window should not become visible on the empty workspace.
- [ ] With tiling still disabled, minimize the single window. The active hint should go away.
- [ ] Maximize a window, then open another app with the Activities overview. The newly-opened app should be visible and focused.
