# ADR 0036: The agent's plans

- **Status:** accepted
- **Date:** 2026-12-06

## Context

Touge showed the agent's plan in the oldest form that ACP has: one list of steps, sent whole each time and replacing the one before. It is in the evidence of a change, with the step that the agent was at when it made the change.

ACP has a newer form, which an agent uses only with a client that declares the `plan` capability. A plan has an id, so an agent can have several. A plan is a list of steps or a whole text in Markdown, which may name the file that the agent keeps it in, by its absolute path. An update replaces the whole plan with its id, even from one form to the other, and a separate update removes a plan. An agent that plans before it edits writes such a text, and until now it reached Touge as an ordinary message or not at all. For a reviewer it is the best answer to what the agent meant to do.

## Decision

1. **Touge declares the capability** and takes both forms. A plan in the old form has no id: it is the only plan of an agent that names none, and is kept apart from the others.
2. **The evidence shows every plan that the agent has now**, oldest first, one under the other. A plan that the agent removed and a plan with nothing in it are left out.
3. **A plan in Markdown is shown as the text that the agent wrote**, with its line breaks, and is not rendered: Touge shows what an agent writes as it is, and rendering needs a dependency.
4. **The file of a plan opens only if it is a file of the task.** Its path is then shown from the task's folder and opens in Touge's files. Any other path is only shown. Touge does not read the file: the text came with the plan.
5. **The conversation says where** the agent wrote a plan, changed one that is text, or gave one up, in one muted line. A change to a plan in steps is not said, because an agent sends one for each step it starts or ends.
6. **Steps are marked as before**: the ones the agent was at when it made the change, in each plan of steps.
7. **The plans are stored** with the task's events, each update as it came.
8. **Removing a plan that is not there does nothing**, as the protocol asks.
9. **No new dependency.**

## Consequences

- An agent with many plans makes the evidence long. They are not folded.
- Markdown is read with its marks.
- A plan of an unknown form makes the SDK refuse the update, so Touge does not see it. Version 2 of the protocol changes that.
- The protocol does not say whether an agent sends its plans again when a session is resumed. Touge has them from its own events either way.
- Changes are still grouped by the agent's summary or by its tool calls, not by its plans.
