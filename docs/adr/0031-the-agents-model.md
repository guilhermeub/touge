# ADR 0031: The agent's model and its other settings

- **Status:** accepted
- **Date:** 2026-12-06

## Context

ADR 0029 read one thing from a session's config options: the mode. An agent says more in the same list. It can offer its models, parameters of a model, how much it thinks before it answers and how fast it answers, each as an option with a category. Touge left them alone, so a user who wanted another model had to change it outside Touge, in the agent's own configuration.

ACP's docs name the categories `mode`, `model`, `model_config`, `thought_level` and `speed`, say that a client must work with a missing or unknown category, and ask clients to show options in the agent's order and the model's parameters near the model. An option is a select by default. A boolean option exists only for a client that says it supports one, and an agent must then offer another way to clients that do not.

## Decision

1. **The settings are the selects in four categories.** Model, model parameter, thought level and speed. They are shown in the order that the agent lists them. The mode keeps its own list, as in ADR 0029.
2. **Every other option is left alone.** An option with no category, or with one that Touge does not know, is not shown. An agent can list anything there, and the message field is not a settings panel. The agent keeps using the value that it has.
3. **No boolean options.** Touge does not say that it supports them, so an agent does not send any.
4. **A row under the message field.** Each setting is a list that shows only its current value. The setting's name is what a pointer over it and a screen reader say. The mode stays where it was, above the button that sends: a column of four lists there would be taller than the field.
5. **Groups are kept.** When an agent groups a setting's values, such as recommended models and older ones, the list shows the groups under their names.
6. **A choice works like a mode's.** While the agent runs, a list shows what the agent says the setting is, also when the agent changes it by itself, and choosing another value asks the agent at once. When the agent is not running, a list starts at the setting's name, which leaves the agent's own value, and a choice goes with the next message. A new task has the same lists.
7. **Only what the agent offers is asked of it.** Touge asks for a change when the agent listed that setting with that value and has another. The agent answers with every option, because one may change another, and that answer replaces what Touge knew: a model that has no thought levels takes that list away.
8. **Nothing is stored for a task.** A setting lasts as long as its session, like a mode. The webview's storage keeps the last lists of each kind of agent, for a new task and for a task whose agent is not running.
9. **A message is one argument.** The commands that send a message take it whole, with its text, files, images, mode and settings, and no longer one argument for each.
10. **No new dependency.**

## Consequences

- The first task ever given to a kind of agent has no lists: nothing has said them yet.
- A remembered list may be out of date. A value that the agent no longer offers is not asked of it, and the message is sent with the agent's own.
- A value alone, such as "Medium", does not say which setting it is until the pointer is over it.
- The crate of ACP's types keeps the speed category behind an unstable feature, so Touge reads it by its name.
- An agent that offers the model only as a boolean, or under a category of its own, shows nothing here.
- What a turn used, in tokens or money, is still left out.
