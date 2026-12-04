# ADR 0015: The timeline of a task

- **Status:** accepted
- **Date:** 2026-12-04

## Context

A task is rarely one request. The user asks, reads, asks for a change, edits a line by hand and asks again. The review showed everything since the task started, so after the third request the user read again what they had already read, to find what was new. The design shows a Timeline tab next to the evidence.

Touge already keeps a snapshot of the task's files after each step of the agent (ADR 0004), in a line of commits outside the branch. What it did not keep is where each request started and ended.

## Decision

1. **Touge keeps the turns of a task.** A turn is one request and what the agent did for it. For each one the store keeps the request and the snapshots of the files at its start and at its end. A new table holds them, and it is removed with the task (ADR 0003).
2. **The timeline is the turns and what changed outside them.** A change of the files between two turns, or after the last one, is listed on its own as the user's edits. It is not attributed to the agent.
3. **A task from before this has no history to show.** What it changed before the first turn that Touge knows is one entry, "before the first turn". Nothing is guessed from the conversation.
4. **The review can show one part of the task.** A part is the diff from one snapshot to another: a turn, the user's edits, or everything since the last request. The backend only reads snapshots of that task.
5. **Marks and approval are of the whole task.** A hunk's id comes from its content against the task's start (ADR 0004), so a hunk of a part is not the hunk that the user marks. In a part, marking as reviewed and approving are disabled, and a notice above the diff says so, with a button back to the whole task.
6. **Lines of a part can be commented on only if the part ends at the current files.** A comment is sent to the agent with the line that it is on, and a line of an older state may not exist anymore.
7. **A part is grouped by step.** The agent's summary describes the whole task, not a turn.
8. **The timeline shares the panel with the evidence.** The panel has two tabs, and the chosen one is layout state (ADR 0008). The part on screen is not kept: opening a task shows all of it.
9. **No new dependency.** The totals of each entry come from git.

## Consequences

- The user can read only what is new, and still decides about the whole task.
- A merge of the target that Touge makes to solve a conflict (ADR 0005) is a change outside a turn, so it is listed with the user's edits.
- A turn that changed nothing is listed, and cannot be opened.
- If Touge is closed while the agent works, the turn ends where the next one starts.
- Undoing a turn and comparing two arbitrary turns are not part of this.
