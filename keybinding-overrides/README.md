# Keybinding overrides for Shatter Shell

These are the system key bindings which should be changed for a consistent user expierence with Shatter Shell.

`src/shortcuts_dialog/welcome_page.ts` offers to do the change automatically.
To achieve this it reads out the relevant sections of these files.
Packagers can install these overrides into `/usr/share/glib-2.0/schemas/` directly.

When adding new stuff here double check whether a section you added here should also be set in the welcome page.
