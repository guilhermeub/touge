# ADR 0034: What the agent tells the user outside its messages

- **Status:** accepted
- **Date:** 2026-12-06

## Context

An agent sometimes has something to tell the user that is not part of its answer: a usage limit that is near, a server for tools that did not start, a model that it replaced with another. Until now it could only write that as an ordinary message, in the middle of its work, or say nothing.

ACP has a session update for it, `notice`: a severity (`info`, `warning`, `error`, or another that a later version adds), a title in plain text that stands alone, and an optional description in plain text. In version 1 of the protocol an agent sends it only to a client that declares the `session.notices` capability. The protocol calls notices live events and not session history: the agent does not keep them and does not send them again when a session is resumed. It leaves to the client where and for how long to show them. A notice with the severity of an error does not fail a request, stop the agent or change the session.

## Decision

1. **Touge declares the capability**, next to the one for compactions (ADR 0033).
2. **A row in the conversation, where it came.** A sign for the severity, the title, and the description under it. It is not a toast and not a line in the status bar: a user who reviews later wants to see at which point of the work the agent said it.
3. **Touge stores it, although the agent does not.** It goes with the task's events, as text and tool calls do, so it is there when the task is opened again. This is Touge's record of what happened in the task. It is not the agent's history, and an agent that resumes the session does not know of it.
4. **Color only on the sign, and only for a warning or a problem.** A warning has the color of what needs attention and a problem the color of what failed. The words stay in the gray of what is secondary, and a notice for information has no color.
5. **A notice changes nothing else.** The task's state and activity stay as they are, whatever the severity, and there is no system notification: an agent may send many, and none of them waits for an answer.
6. **Each one is shown.** Two notices that say the same are two rows, as the protocol says they are two events.
7. **The agent's words, as they came.** The title and the description are plain text and are not translated or read as markdown. Only the sign's name for a screen reader is Touge's.
8. **A severity that Touge does not know** is shown as one for information. A notice without a title is dropped.
9. **No new dependency.**

## Consequences

- An agent that does not send notices shows nothing here, and one that writes them as messages still does that.
- A notice that comes while the user looks at another task is seen only when they open the conversation.
- An agent that repeats a notice often fills the conversation with it. If that happens in practice, rows that follow each other and say the same can be joined.
- Nothing can be dismissed: the rows are part of the record of the task.
