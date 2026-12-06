# ADR 0033: When the agent makes its context shorter

- **Status:** accepted
- **Date:** 2026-12-06

## Context

An agent whose context fills up replaces the conversation so far with a summary of it, and goes on from the summary. From then on it no longer has the details of what came before: a file it had read, a rule the user had given. ADR 0032 showed this only as a count of tokens that went down. A user who reviews the agent's work wants to know where it happened, because it explains why the agent starts to get wrong something that was settled.

ACP has a notice for it. An agent says that a compaction started, ended, failed or was cancelled, each with an id, and may send the summary that it kept, whole or in pieces. In version 1 of the protocol an agent sends this only to a client that declares the `session.compaction` capability. The notice has its place in the conversation and does not tell the client to drop anything.

## Decision

1. **Touge declares the capability.** It is the first client capability that Touge declares: the file system and the terminal stay the agent's own.
2. **A line in the conversation, where it happened.** In the gray of what is secondary, like the agent's thoughts. It says that the agent made the conversation up to there shorter and no longer has the details of what is above.
3. **The summary opens with a click.** What the agent kept, when it says, is closed under the line. A reason for a failure is shown the same way.
4. **The line follows the compaction.** One that is in progress, failed or was cancelled says so, without the color of what needs the user: nothing depends on the user. A status that Touge does not know gets a general sentence. One that was in progress when the agent went away is shown as stopped.
5. **It is part of the conversation.** A compaction is something that happened in the task, so its notices are stored with the conversation's events, as the tool calls are: each notice as it came, put together by id when the conversation is shown.
6. **The timeline marks the turn.** Under a turn in which a compaction ended, a line says so. The turn is found by counting the user's messages after the compaction, from the end, because an old task's first turns may be missing from its history.
7. **No notification, and nothing to answer.** It is routine for an agent.
8. **Touge does not ask for one.** ACP has no method for it. An agent that takes a command for it lists the command after a slash.
9. **A compaction during a summary for the review is shown too.** It changes the session, not only that request.
10. **No new dependency.**

## Consequences

- Nothing above the line is hidden or marked. The conversation is still what happened, even if the agent has it only as a summary.
- An agent that does not send the notice, or sends an ordinary message about it, shows nothing here.
- A summary's blocks that are not text are left out.
- The timeline's mark is on the wrong turn if a message of the user has no turn in the task's history, such as one that failed before it was sent.
