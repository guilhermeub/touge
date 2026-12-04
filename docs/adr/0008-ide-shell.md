# ADR 0008: The window is an IDE shell

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Touge looked like a web page: a top bar of buttons, a list of tasks and one screen at a time. The design in `docs/design/workspace.html` is the window of an IDE: its own title bar, an activity bar, a sidebar, tabs, panels that the user resizes and a status bar. Two parts of it are more than styling. The title bar belongs to the operating system, and panel sizes have to be kept somewhere.

## Decision

1. **Touge draws its title bar.** On macOS the window uses Tauri's overlay title bar style with a hidden title: the system still draws the window buttons, over the bar, and the bar leaves room for them. The system keeps moving, resizing and full screen.
2. **Windows and Linux keep the system's frame for now.** There the bar sits below the system's title bar. Drawing the window buttons ourselves is a separate piece of work, with its own rules on each system.
3. **The bar moves the window through Tauri's drag regions.** This needs one more permission, `core:window:allow-start-dragging`. Controls in the bar are not drag regions.
4. **The search field in the bar is only a button.** It shows where the command palette will open. It does nothing until the palette exists.
5. **Panels are resized by a splitter of our own.** It is a `separator` that the pointer drags and the arrow keys move. No layout library: four panels do not need one.
6. **Layout is kept in the webview's storage.** Panel sizes, whether the sidebar and the bottom panel are open, and the open tabs of each repository. It is not in the database: it describes a window on one computer, and losing it costs nothing.
7. **One task is on screen at a time.** Tabs remember which tasks are open, not where each one was scrolled. The task on screen draws its changed files into the sidebar.
8. **The interface uses the system's font.** IBM Plex Mono ships with the app for code, and Inter for systems that have neither San Francisco nor Segoe UI. Icons come from Lucide.
9. **Color means something.** The interface is gray. Color is for the diff, for tests and for what waits for the user. State is never shown by color alone.

## Consequences

- On Windows and Linux the window has two bars until Touge draws the frame there.
- In full screen on macOS the bar keeps the empty room of the window buttons.
- Clearing the webview's data resets the layout. A second computer starts with the default one.
- The window is at least 1000 by 600 pixels. The layout no longer stacks its columns on narrow windows.
- Opening a tab again loads the task's conversation again.
