# ADR 0016: Undoing changes

- **Status:** accepted
- **Date:** 2026-12-04

## Context

In the review the user could approve a task or ask the agent for changes. To refuse a change, they had to ask the agent to remove it and review the result again, or edit the files by hand. Touge already keeps a snapshot of the task's files at each point of its history (ADR 0004, ADR 0015), which is what taking a change back needs.

## Decision

1. **The user can take back a part of the task's history.** A turn, their own edits or an earlier undo, from the timeline. The files become what they were before that part, and what changed after it stays.
2. **The user can discard one change of the review.** Its hunks are taken back from the files. Some hunks of a renamed file are taken back where the file is now; all of them take the name back too.
3. **It is git that applies it, in reverse, and only whole.** The patch between the two snapshots is checked first. If later changes are in the same places, nothing is touched and the user is told which files are in the way. Touge does not merge and does not leave a file half undone.
4. **Not while the agent works.** The agent is changing the same files.
5. **An undo is part of the history.** Touge takes a snapshot before and after it and keeps both in a new table, removed with the task (ADR 0003). The timeline lists it as its own entry, apart from the user's edits, and it can be undone like any other.
6. **The agent is told with the next request.** It does not see the files change, so the request that Touge sends carries a note with the files that had changes undone. The conversation shows the request as the user wrote it.
7. **It asks first.** A dialog names what goes back and the files. It is the only step, because the undo can be undone.
8. **Review marks are left alone.** A mark belongs to a hunk's content (ADR 0004). Hunks that remain keep theirs, and hunks that are gone have none to keep.
9. **No new dependency.**

## Consequences

- A change can be refused without the agent.
- An undo that cannot be whole is refused, even when most of it could be applied. The user can discard single changes instead, or ask the agent.
- Only the files go back. The agent's conversation keeps everything that it did.
- The note to the agent is in English, like everything that Touge writes to an agent.
- A file that is not valid UTF-8 can be taken back with a part of the history, but not by discarding one of its hunks.
- Undoing single lines, and undoing after the task is approved, are not part of this.
