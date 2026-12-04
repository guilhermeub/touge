# ADR 0011: Touge runs the tests itself

- **Status:** accepted
- **Date:** 2026-12-04

## Context

The evidence for a change said "Passed, says the agent". That is a claim, and the agent that made the change is the one making it. Sometimes Touge could not even find the command in the agent's steps. The README promises that verification is built in, and that every change carries its evidence. A claim is not evidence.

## Decision

1. **A repository has a test command.** It is kept with the setup and run commands, in Touge's data, and never read from the repository (ADR 0006). It passes when it exits with success.
2. **Touge runs it in the task's worktree and keeps the result.** The result is the command, whether it passed, the end of its output and when it ended. One result per task, the last one, in the local database.
3. **A result is about a snapshot.** Before the tests start, Touge takes a snapshot of the task's files, the same kind the review uses (ADR 0004). The result is out of date as soon as the review's snapshot is another one. A file that changes while the tests run makes the result out of date too, which is the safe side.
4. **Touge's check and the agent's claim are shown apart.** "Passed, checked by Touge" is above "Passed, says the agent", and neither replaces the other.
5. **Only the exit status is read.** Touge does not parse the output of any test framework, so it does not know which tests ran or failed. The output is there to read.
6. **Tests of different tasks can run at the same time.** Unlike the run command, they are not expected to use a fixed port. Starting a task's tests again stops its earlier run.
7. **A stopped run is not a result.** It is shown until the next run, and the stored result stays the earlier one.
8. **Running after each turn is a choice, off by default.** With it on, the tests start when an agent finishes a turn, not when it stops or fails. Slow test suites would otherwise use the machine without being asked.
9. **Approval warns and does not block.** The dialog says when the tests failed, are out of date or still run. The user decides, as with changes that are not marked as reviewed.
10. **The agent's steps are in the bottom panel.** The Agent log tab lists every tool call of the task in order, so the review does not need the conversation to see what was run.

## Consequences

- A repository without a test command gets no check, and approval does not warn about that.
- The result is not sent to the agent. Asking it to fix a failure is still the user's message.
- A test command that passes without testing anything is trusted. Touge checks the exit status, not the tests.
- Tests that write to the worktree change the snapshot and make their own result out of date. Build output belongs in ignored folders.
- The Problems tab of the design is still left out: it needs a language server.
