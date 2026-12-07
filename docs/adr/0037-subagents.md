# ADR 0037: The agent's subagents

- **Status:** accepted
- **Date:** 2026-12-06

## Context

An agent may hand part of its work to other sessions that it starts and runs itself. Until now Touge saw such a subagent as one long tool call, or did not see it at all: what it read, ran and changed, and what it waited for, did not reach the conversation or the review.

ACP tells of them to a client that declares the `subagents` capability. The agent announces a subagent in its parent's session, with a title, a description and what it is doing, and sends the rest of what happens in it over the same connection, under the subagent's own session id: its text, its tool calls, its plans, its requests for permission and its questions. A subagent may have subagents. Messages between two sessions are told as updates of their own. The client only watches: it must not send a message to a subagent, load it, close it or change its mode, and when the user stops the turn it answers only what the task's own session waits for.

## Decision

1. **Touge declares the capability**, and reads the session id of every update, permission request and question. An id other than the task's own session is a subagent's.
2. **What happens in a subagent is stored under its session id**, with the task's other events and in the order it came. Its usage, its commands, its modes and its settings are dropped: the status bar and the message field are about the task's own session.
3. **A subagent is a block in the conversation**, where the agent first spoke of it: its title, its description and what it is doing, closed until it is clicked. Open, it has what happened in it, shown as in the task's own conversation, and the subagents that it started, as blocks inside it, however deep.
4. **A block opens by itself while something in it waits for the user.** A permission or a question of a subagent is answered there, and is in the list of what waits with the name of the subagent that asks. It notifies like the task's own.
5. **Touge only shows subagents.** It does not send them messages, stop one of them or change how they work.
6. **Stopping the turn closes what the task's own session waits for**, as before. What a subagent waits for stays until the agent says that the subagent stopped. Its unfinished tool calls are then closed too.
7. **An agent that is gone takes its subagents with it**: the ones that were working are shown with no state, and what they waited for is closed.
8. **A message between two sessions is shown with who sent it and to whom**: the title of a subagent, the main agent, or another session when the agent does not say or Touge does not know the id. It is never shown as the user's.
9. **A session that the agent never announced** is shown as a block of its own in the task's conversation, without a title.
10. **A subagent's tool calls count in the review** like the task's own: a change is put under the call that made it, the steps of a change say which subagent made each, and the context of a change has what the subagent read and ran. A subagent's plans are not in the evidence, which shows the task's.
11. **No new dependency.**

## Consequences

- If an agent never says that a subagent stopped, what the subagent waited for stays in the list after the turn was stopped, until the agent stops.
- A tool call of a subagent is found by its id, like any other. Two sessions that used the same id for different calls would be mixed in the review. The protocol does not forbid it, and no agent is known to do it.
- A tool call may point to the session that it started. Touge does not read that: the block is where the agent announced the subagent, which may be a little before or after the call.
- A subagent's block can be long when it is open. It is not paged.
- A message of the user that the agent replays inside a subagent is not shown. What the parent asked is shown only if the agent tells it as a message between sessions.
- The task's activity in the list is still what its own session does.
