# ADR 0012: Telling the user what needs them

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Several agents can work at once, and the user does something else meanwhile. Until now Touge only showed a count in the title bar, so an agent could wait for a permission for as long as the user did not look. The README says that attention is managed: the user sees only what needs them.

## Decision

1. **The backend decides what is worth telling.** One rule maps an event of a task to a notice: the agent asks for a permission, finishes its turn, fails or is gone, or the tests that Touge ran after the turn fail. It lives next to the task's state, which is the source of truth.
2. **Nothing the user did is told.** Stopping a turn, answering a request and closing Touge are not news to the person who did them.
3. **The screen writes the text.** A notice carries the task and its kind. The interface has the language, so it writes the notification and sends it back to be shown (ADR 0002).
4. **A notification is shown only when Touge is not in front.** With the window focused, the list and the marks are enough. Clicking a notification shows the window and opens the task.
5. **Notifications come from the official Tauri plugin and stay on the machine.** They carry the task's title and, for a permission, the agent's own words for what it wants to do. Nothing is sent anywhere else. They can be turned off, and that choice is kept on this computer.
6. **One list for everything that waits.** The title bar opens it. Most urgent first: permissions, which block an agent, then stopped tasks, failed tests and tasks ready for review. It is computed from the tasks, not stored.
7. **A permission can be answered from the list.** The request is shown as in the conversation, with what the agent wants to run always open, so the user never approves something they cannot read.
8. **The icon counts what is urgent.** Tasks that wait for a permission and tasks that stopped without being seen. Tasks ready for review are in the list but not in the count: they block nobody.
9. **A task that changed unseen is marked.** In the sidebar and in its tab, with weight and not with a new color. Looking at the task with the window focused clears the mark. Which tasks are marked is layout state, kept in the webview like the open tabs (ADR 0008).

## Consequences

- Only the open repository's tasks are told about. Agents of another repository do not run while it is closed.
- The list has no memory: something that stopped needing the user is gone from it, and there is no history of notifications.
- The system decides whether a notification makes a sound or shows at all, for example during a focus mode. Touge cannot tell that it was hidden.
- On Windows the icon has no count, and a click on a notification is reported only while it is on screen.
- A click on a notification that was shown by an earlier launch opens Touge, but not the task.
