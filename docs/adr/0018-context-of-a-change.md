# ADR 0018: The context of a change

- **Status:** accepted
- **Date:** 2026-12-04

## Context

The review shows what the agent changed, its steps and its tests (ADR 0004, ADR 0011). It did not show what the agent looked at before it changed something. A reviewer could not tell a change made after reading the code around it from one made blind.

ACP tool calls carry a `kind` (read, edit, delete, move, search, execute, think, fetch, switch_mode, other) and the `locations` of the files they touch. Both are optional, and the protocol calls locations a way to follow along, not a record of access. Touge kept the locations and dropped the kind.

## Decision

1. **A third tab in the evidence panel: Context.** For the change on screen, it shows what the user asked, the files that the agent read and did not change, its searches and its commands. With a part of the timeline chosen, the change on screen is of that part, and so is its context.
2. **The context of a change is that of its turns.** A turn starts at a request of the user. The turns of a change are those with a step that made one of its hunks.
3. **Only what the steps say.** Touge keeps the kind of each tool call with the event and asks the agent nothing. A change that no step made, such as the user's own edits, has no context, and the tab says so.
4. **Changed with no recorded read.** A file that existed before and was changed with no earlier `read` step that names it, in any turn, is listed apart. It is a note in the tab's ordinary gray, and it says that the agent may have read the file in a way that it did not report.
5. **Agents that do not say what their steps do.** When no step of those turns has a kind, the tab says that Touge cannot tell what the agent read. It lists and warns about nothing.
6. **Paths only.** What a file contained when the agent read it is not kept. A path opens the file as it is now.
7. **It is put together in the interface**, from the events it already has, like the rest of the evidence. The review tells it the task's folder, to show paths as the diff does.
8. **No new dependency.**

## Consequences

- The reviewer sees what a change was based on, next to its evidence.
- The tab is as good as the agent's reports. An agent that reads files with a shell command shows them as commands, and the files it changed appear as not read.
- Tasks from before this have no kinds, so their context is only what the user asked.
- Tokens, cost and the agent's reasoning are not part of this.
