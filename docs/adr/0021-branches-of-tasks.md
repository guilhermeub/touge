# ADR 0021: Branches of tasks

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Each task has a branch and a worktree of its own (ADR 0001), and an approved task goes to the repository's current branch (ADR 0005). Nothing showed how the two stood: a task could be many commits behind until Approve found a conflict. A conflict was the only reason to bring the current branch into a task, and that asked the agent.

The folder and the branch of a delivered task stayed until the task was deleted with its conversation. A folder with dependencies installed can take hundreds of megabytes.

## Decision

1. **A third view of the sidebar: Branches.** The repository's current branch, and under it each task with a folder: its branch, the commits it is behind and ahead, whether it has work that is in no commit, the files in conflict, and whether it has a pull request. Tasks in progress come first, delivered ones after.
2. **Only the branches of tasks.** Touge is not a git client: the repository's other branches are not listed, and the current branch is changed elsewhere.
3. **Read with git, on request.** `rev-list --left-right --count` for the commits, and the conflict check that Approve uses, against the task's last snapshot. The view is read when it opens, when the window gets the focus and when a task changes its state. No file watcher.
4. **A task that is behind can be updated without the agent**, when the merge needs no help. Touge takes a snapshot, commits what the folder has, and merges the current branch into the task's branch. With conflicts nothing is touched, and the way is the one that exists: Approve asks the agent to resolve them.
5. **A merge, not a rebase.** The task's snapshots and reviews point at its commits, and a rebase would leave them pointing at nothing.
6. **Not while the agent works**, and not while the editor has unsaved changes of that task.
7. **The update is a stretch of the timeline**, so what came can be read by itself. It cannot be undone from there. Undoing takes changes out of the files (ADR 0016), while the merge commit stays: the task would then remove from the current branch what it had just received.
8. **The folder and branch of a delivered task can be deleted, and the conversation kept.** Only if the branch is in the current branch or has a pull request, and after a confirmation that names what is lost. Such a task shows its conversation and nothing else.
9. **A task still goes to the repository's current branch.** No other target per task.
10. **No new dependency.**

## Consequences

- Being behind is seen before Approve, and fixed with one click when there is no conflict.
- Updating commits the task's work to its branch earlier than Approve would, with the task's title as the message. The review is the same: it compares with where the two branches meet, which the merge moves.
- The agent is not told that its files changed in an update. It reads files again before it edits them.
- The conflicts in the view are of the last snapshot, so edits made since then are not counted until the task is opened.
- The size of each delivered folder is measured each time the view is read, which takes longer with many of them.
- After a cleanup, the task's history of changes is gone with its snapshots. Its conversation still names them.
- Starting a task from another branch, fetching from a remote and a history of commits are not part of this.
