# ADR 0009: Commands and keyboard shortcuts

- **Status:** accepted, amended by [ADR 0013](0013-search-and-file-operations.md)
- **Date:** 2026-12-04

## Context

Everything in Touge was done with the pointer. The design has a search field that finds tasks, files and commands, and shortcuts for the review. Both need to know what can be done right now, and that changes with the task and the view on screen.

## Decision

1. **Each component offers its own commands.** A command has a label, maybe a shortcut, and whether it can run now. A component offers commands while it is on screen, so the palette and the shortcuts never reach something that is not there.
2. **The palette lists commands, tasks and changed files in one field.** Tasks and files are commands too: running one opens it. It matches the typed words anywhere in the label, without case or accents. No search library.
3. **Files are the open task's changed files.** Finding any file of the repository belongs with the file editor.
4. **Shortcuts are handled inside the window.** One listener on the page. Touge registers no shortcut with the operating system, so nothing happens while another app is in front.
5. **`mod` is ⌘ on macOS and Ctrl elsewhere.** Shortcuts are shown the way each system writes them.
6. **A letter alone is a shortcut only where it cannot be text.** `J`, `K`, `R` and `C` do nothing in a text field, and neither does ⌘↵. While a dialog is open, the palette included, no shortcut runs.
7. **A shortcut never skips a confirmation.** ⌘↵ opens the same dialog as the Approve button.
8. **⌘W keeps closing the window.** It belongs to the system's menu. Closing a tab is in the palette and on the tab.

## Consequences

- Shortcuts cannot be changed by the user yet.
- A command exists only while its component is mounted: the review's commands are not in the palette from the conversation.
- The palette shows what was on offer when it opened. A command that stops being possible while it is open stays listed until it is opened again.
- A new shortcut has to be checked against the system's menu by hand.
