# ADR 0005: How an approved task is delivered

- **Status:** accepted
- **Date:** 2026-12-04

## Context

A reviewed task has to reach the user's code: merged into their branch, or as a pull request. Both write to places that matter more than a task's worktree, so they must be predictable and never surprise the user.

## Decision

1. **Touge commits, not the agent.** On approval, Touge commits what the agent left uncommitted, with the user's git identity, the repository's hooks and a message that the user can edit. It adds no trailer of its own.
2. **Approval is for what the user saw.** The approval names the last snapshot in the review and the target branch. If either changed, nothing happens and the review is shown again.
3. **The merge is local and all or nothing.** Touge merges the task's branch into the branch that is checked out in the repository, with a merge commit. It first checks for conflicts without touching any file, and it never pushes that branch.
4. **Conflicts are resolved inside the task.** Touge merges the target into the task's worktree and asks the agent to resolve the conflicts. The result goes through review like any other change.
5. **Pull requests go through the GitHub CLI.** `gh` already has the user's login, so Touge stores no token and needs no account, in line with [ADR 0001](0001-review-first-acp-tauri.md). The push never forces.
6. **The review compares with the common ancestor** of the task and the target, not with where the task started. After the target is merged into a task, the review still shows only the task's own changes.
7. **A delivered task stays.** Its worktree, branch and conversation are kept until the user deletes it, so the work can go on.

## Consequences

- A task usually ends as one commit plus a merge commit. Commits by the agent are kept as they are.
- Resolving conflicts adds a commit to the task for the work so far, with the task's title as its message.
- Pull requests work only on GitHub, and only where `gh` is installed and logged in.
- Touge does not follow a pull request after opening it.
- Delivered tasks use disk space until they are deleted.
