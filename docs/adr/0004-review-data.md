# ADR 0004: Where the review's data comes from

- **Status:** accepted
- **Date:** 2026-12-03

## Context

The [review screen](../design/review-screen.html) groups changes by intent, orders them by risk and shows why each one was made, which tests ran and what is not covered. ACP reports tool calls and sometimes a plan, but none of those.

## Decision

1. **The diff is the final result.** Touge compares the files from before the task with the last snapshot, instead of showing every edit on the way. `git blame` over the snapshots of [ADR 0003](0003-local-task-storage.md) tells which step last changed each part.
2. **The agent describes its own changes.** When a turn ends and the changes are new, Touge asks the agent for a summary in the same session, as JSON. It works with any ACP agent. The request and the reply are not part of the conversation, and permission requests are refused meanwhile.
3. **Nothing is hidden.** Changes that the summary leaves out are shown as a group of their own. Without a usable summary, changes are grouped by step.
4. **Claims are shown as claims.** Risk and test results are the agent's opinion, and the screen says so. Where Touge recorded the test command, its output is one click away.
5. **Comments are sent together.** Each message starts a turn that can change the diff, so comments wait until the user requests changes.
6. **The diff is plain HTML.** The README plans CodeMirror 6 for the editor and the diff. Reading a diff does not need an editor, so CodeMirror waits until Touge can edit files.

## Consequences

- Every turn that changes files costs one more request to the agent.
- A part of the diff that several steps changed is linked only to the last one.
- Reviewed marks belong to the content of the diff. If the agent changes a part again, its mark is gone.
