# ADR 0003: How tasks, steps and changes are stored

- **Status:** accepted
- **Date:** 2026-12-03

## Context

[ADR 0001](0001-review-first-acp-tauri.md) asks for a local SQLite database that links every change to the agent step that produced it, from day one. ACP reports a diff for some edits, but not for all of them: an agent that edits files with a shell command such as `sed` sends only the command. Diffs from ACP alone would miss real changes.

## Decision

1. **The conversation is an append-only log.** Everything the user and the agent do in a task is stored in order, in Touge's own event format. The screen is rebuilt from that log, so it does not depend on the agent replaying its history.
2. **Changes are git snapshots.** When a tool call ends, Touge records the state of the task's worktree as a git commit and links it to that tool call. The difference between two snapshots is what the step changed, whatever tool made the edit.
3. **Snapshots stay out of the way.** They use their own index file and live under `refs/touge/`, so the task's branch, index and history are not touched.
4. **Only the Rust backend opens the database.** The webview has no SQL access.
5. **Worktrees live in `~/.touge/worktrees`.** The system's application data folder has a space in its path on macOS, which breaks some build tools.

## Consequences

- Steps are tool calls. Grouping them by intent is left to the review screen (M3).
- When tool calls overlap, a change can be linked to the one that ended first.
- Files ignored by git are not part of a snapshot.
- Snapshots use disk space in the repository until their task is deleted.
