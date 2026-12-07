# ADR 0035: What the agent asks the user

- **Status:** accepted
- **Date:** 2026-12-06

## Context

Until now the only thing an agent could ask through Touge was a permission for a tool call. An agent that needs to know something to go on, such as which of two databases to use, had to end its turn with the question in a message, or guess.

ACP has a request for it, `elicitation/create`, that an agent sends only to a client that declares the `elicitation` capability. It has two modes. In form mode the agent sends a message and a flat schema of what it asks for: text (with limits of length, a format and a pattern), numbers with limits, yes or no, one of a list, and several of a list. The client answers that the user accepted, with the values, or declined, or that the question was cancelled. In URL mode the agent asks the client to open a page. The protocol asks the client to say which agent asks, to let the user refuse, and to check the values before it sends them. It asks agents not to use a form for secrets.

## Decision

1. **Touge declares form mode only.** Opening a page because an agent asked needs care of its own, and is left for later (ADR 0038 adds it). A question in another mode is answered with the error that the protocol gives for it.
2. **A form in the conversation, where the question came.** Under the name of the agent that asks: its message, one field for each thing it asks for, a button that answers and one that refuses. It is not a dialog: a question from one task must not interrupt the review of another.
3. **The task waits for the user**, as with a permission: the same state, a system notification with the agent's message, and a line in the list of what waits for the user, which opens the task. The answer puts the task back to work.
4. **Values are checked before they are sent**: what is required, the limits of length, of size and of how many, and that an e-mail address or a URL looks like one. What is wrong is said under its field, only after the user tries to send. A field that is not required may stay empty and is then left out of the answer.
5. **A pattern is not checked.** The protocol asks a client that evaluates an agent's regular expression to bound it, and the web view has no way to. The agent gets the text and can refuse it.
6. **The fields start with what the agent proposes**, and a yes or no always has an answer.
7. **A question that Touge cannot show whole is closed.** If a field is of a type that this version does not know, Touge answers that the question was cancelled and says so in the conversation, with the agent's message. A form without that field would answer another question.
8. **Stopping the turn answers every open question as cancelled**, as it does with permissions, and so does a question that comes while Touge asks the agent for the summary of its changes.
9. **The question and its answer are stored** with the task's events, the answer as the values that were sent. This is the record of what the user told the agent. An agent that asks for a secret in a form, against the protocol, gets it stored in Touge's database on this computer.
10. **No new dependency.**

## Consequences

- The fields come in the order of their names, not in the agent's order: the protocol's type in the SDK does not keep it. Its own note says that this changes in the next major version.
- A question can only be answered in its task, not from the list of what waits for the user.
- A date and a time are taken in the computer's time zone and sent in UTC.
- An agent that asks outside a turn is asked too, and its task waits for the user until the answer.
- A question's id is a number that Touge gives it, and starts again with the agent. An answer is put on the newest question with its id.
