# ADR 0032: The agent's context and what a session cost

- **Status:** accepted
- **Date:** 2026-12-06

## Context

An agent works inside a context of a fixed size, and a long task fills it. The user learned that only when the agent made the conversation shorter by itself or failed. What a task cost was not shown anywhere either.

ACP has a `usage_update` for this: the tokens in the session's context now, the tokens that the context holds, and, when the agent counts it, what the session has cost so far in a unit that the agent names, a currency's code or something else such as credits. An agent may send it or not, and Touge dropped it.

## Decision

1. **The status bar says it, for the task on screen.** How many tokens the context has of those it holds, such as `53K / 200K`, and after it the cost when the agent gives one. An agent that says nothing shows nothing.
2. **Color only when the context is nearly full.** From four fifths of the context on, the count takes the color of what needs the user. The share is fixed and is not a setting.
3. **The cost is written in the agent's unit.** A unit of three letters is written as money in the interface's language. Any other is written as the amount before the unit's name. Touge does not convert or add costs: tasks of different agents do not count in the same unit.
4. **Only the last usage of a task is kept, apart from the conversation.** An agent can send one after every step, and a log with all of them would mostly be numbers that nothing reads again. A table with one row per task holds the last one, which a task shows when it is opened, also when its agent is not running or Touge was closed. It is deleted with the task.
5. **It is not what a turn used.** ACP's count of the tokens of one turn is not stable yet, and is left out.
6. **No new dependency.**

## Consequences

- The number of a task whose agent is not running is the last one that the agent said. An agent that starts again and cannot resume the session has an empty context, and the old number stays until it says a new one.
- A cost is the session's. A task whose agent lost the session starts counting again, and the cost so far is replaced by the new session's.
- An agent that makes the conversation shorter is seen only as a count that went down. ACP's notices of compaction need a capability that Touge does not declare.
- A cost under half of the currency's smallest part is written as zero.
