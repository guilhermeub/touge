# ADR 0006: What a task needs before it can be tried

- **Status:** accepted
- **Date:** 2026-12-04

## Context

To build Touge with Touge, a task has to be more than a diff. Its worktree starts without the files that git ignores, such as `node_modules`, so the agent cannot even run the tests. The user cannot start the changed app from Touge. And a development build shared the data of the Touge in use, so trying a change could damage real tasks.

## Decision

1. **Development builds keep their own data.** A debug build uses another identifier, another worktree folder and a window title that says so. The installed app and the one under test never share a database.
2. **Each repository has a setup command.** Touge runs it in every new worktree before the agent starts, and the conversation shows its output. If it fails, the agent starts anyway: it can often tell what is missing, and the user's message is not lost.
3. **Each repository has a run command.** It starts the app from a task's worktree, and the task shows its output. Only one runs at a time, because apps in development tend to use a fixed port. Starting one stops the other.
4. **Each repository has environment variables** for the agent and for both commands. They are how tasks share a build cache.
5. **Commands live in Touge's data, not in the repository.** The user types them. A file in the repository would run someone else's commands on the first task after a clone.
6. **Output, not a terminal.** The run command's output is shown as text and kept in memory only. The interactive terminal planned in the README is left for later. *Superseded by [ADR 0010](0010-editor-and-terminal.md): the panel now has a terminal next to the output.*
7. **The installed app is a local, unsigned build.** Distribution to other people is a separate decision.

## Consequences

- The commands have to be set once per repository and per computer.
- A setup command makes every task slower to start, by as long as it takes.
- Two tasks cannot be tried side by side.
- Touge stops the run command and everything it started, but not what a setup command leaves behind.
- Colors and progress bars in the output are reduced to plain lines.
