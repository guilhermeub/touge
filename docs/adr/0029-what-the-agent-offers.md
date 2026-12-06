# ADR 0029: What the agent offers when it is asked

- **Status:** accepted
- **Date:** 2026-12-06

## Context

A message to an agent was plain text and nothing else. An agent says more over ACP than Touge read: the commands that it takes at the start of a message, the modes that it can work in, such as planning before it edits, and what it thinks before it answers. A user who knew a command typed it from memory, a file was named by typing its path, and the only mode was the one that the agent started in.

ACP has two ways to change a mode. The older one is a list of modes with `session/set_mode`. The newer one is the session's config options, where a mode is one option among models and the like, changed with `session/set_config_option`. The protocol's docs ask clients to use the options when an agent gives them, and say that the older methods will be removed.

## Decision

1. **Commands are listed, not run by Touge.** When a message starts with a slash, the field lists the commands that the agent said it takes, with what each does, and completes the chosen one. The command goes to the agent as the message's text, which is how ACP runs one.
2. **A file is pointed to with an at sign.** The field lists the task's files, by name before folder, and a new task lists the repository's. The files that a sent message names go to the agent as resource links after the text. Links and not the files' text: every agent must take a link, the agent reads the file as it is when it gets there, and the conversation's log does not keep a copy of each file.
3. **What a message points to is read from its text.** A path after an at sign that is one of the files counts, whether it was chosen from the list or typed. Touge checks again that each file is in the task's folder before it sends the link.
4. **The agent's modes are shown, and none is forced.** A list next to the field has the modes that the agent offers. While the agent runs, it shows the mode that the agent is in, also when the agent changes it by itself, and choosing another asks the agent at once. When the agent is not running, the list starts at "the agent's own mode" and a choice goes with the next message.
5. **A mode lasts as long as its session.** Touge does not store a task's mode. An agent that starts again is in its own mode until the user chooses another. This keeps the earlier choice not to force a way of asking for permission.
6. **The options first, the older modes otherwise.** Among the session's config options, only a select in the mode category is read. Without one, the older list of modes is used. Models, and every other option, are left alone.
7. **Commands and modes are not part of the conversation.** They say what the running session offers, so they are shown and not stored. The webview's storage keeps the last commands and modes of each kind of agent, because an agent says them only once its session runs: that is what a new task, and a task whose agent is not running, can list.
8. **What the agent thinks is stored and shown closed.** It is part of what happened in the task, so it is kept with the conversation. It is shown where it came, in the gray of what is secondary, and opens with a click. What the agent thinks while it writes a summary for the review is dropped with the rest of that exchange.
9. **No new dependency.** The ACP SDK already has every type.

## Consequences

- The first task ever given to a kind of agent has no list of commands and no modes: nothing has said them yet. They appear once that agent has run.
- A remembered list may be out of date. A command that the agent no longer has goes to it as text, and a mode that it no longer offers is not asked of it.
- A file that is in the repository but not in a new task's folder, such as one that git does not track, is named in the text and gets no link.
- A path with an at sign in a message that is not meant as a file, and happens to be one, is linked.
- Images and other attachments, the choice of model, and what a turn used are still left out.
- When ACP removes the older modes, the code for them goes with one branch of the session.
