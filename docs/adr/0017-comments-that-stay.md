# ADR 0017: Comments that stay

- **Status:** accepted
- **Date:** 2026-12-04

## Context

A review comment was deleted when it was sent to the agent (ADR 0004). After the agent's turn, the user had to remember what they had asked for and look for it in the new diff. Nothing said whether the agent had done it, refused it or missed it.

## Decision

1. **A comment stays after it is sent.** It is still shown on its line, with a word for its state: not sent yet, sent and waiting for the agent, answered, or resolved.
2. **The agent answers each comment.** When the turn that received the comments ends, Touge asks the agent what it did about each one. It is the same hidden request that asks for the summary (ADR 0004): same session, a JSON reply, no tools, not part of the conversation. The comments are numbered in the request and the reply uses the numbers. When the changes also need a summary, one request asks for both.
3. **Nothing is invented.** A comment without an answer, because the agent left it out, the reply could not be read or the turn was cancelled, stays as sent. It is asked about once for each time that it is sent.
4. **The user can reply.** A reply is written under the agent's answer and waits, like a new comment, for the next request for changes. It reopens a resolved comment.
5. **Only the user resolves.** The agent's answer does not close a comment. A resolved comment is one line in the diff and can be reopened.
6. **Approving warns, it does not block.** The review shows how many comments are not resolved, and the approval dialog says it again, next to the changes that are not marked as reviewed.
7. **A comment whose line changed is still shown.** It is listed above the diff with its thread, apart from the lines, because the line that it was on is gone.
8. **Where it is kept.** The comment has its state in its own table, and what was said under it is in a new one, removed with the comment and with the task (ADR 0003).
9. **The agent's answer is not translated**, like everything that an agent writes.
10. **No new dependency.**

## Consequences

- The user sees, next to each request, what the agent says that it did about it. It is the agent's word, like the summary: the diff is what shows whether it is true.
- Asking about the comments costs one more request to the agent after the turn, only when comments were sent.
- Comments sent before this are gone, as they were deleted then. Comments that had not been sent are kept, as not sent.
- Comments on lines that did not change, or on a whole file, and comments while reviewing one part of the timeline, are not part of this.
