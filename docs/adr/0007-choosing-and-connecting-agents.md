# ADR 0007: Choosing and connecting agents

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Touge is agent agnostic ([ADR 0001](0001-review-first-acp-tauri.md)), but the only way to use an agent other than Claude was to write a configuration file, and the only help with a missing login was a command for Claude in an error message. The ACP project now keeps a registry of agents, and ACP agents advertise how the user can log in.

## Decision

1. **Touge knows a few agents by name:** Claude, Codex and Gemini CLI, with the package and version that the ACP registry lists for each. `npx` downloads an agent the first time it is used.
2. **The list is fixed in each release.** Touge does not read the registry when it runs, so it makes no network request of its own and a task never changes agent version without a new release of Touge.
3. **Each task picks its agent** when it is created and keeps it. Tasks from before the choice use the default, as they did.
4. **`config.json` adds one more agent** to the list and, when present, is the default. It is also the place for agents that need an API key in their environment.
5. **Touge asks the agent whether it is connected** by starting it and opening a session in an empty folder.
6. **Login is the agent's own.** For methods that the agent handles, Touge calls `authenticate` and the agent opens the browser. For methods that need a terminal, Touge shows the command to run, because it has no terminal yet. Methods that need a secret are not offered.
7. **Touge keeps no credentials.** Each agent stores its own login.

## Consequences

- Newer agent versions arrive only with a new release of Touge.
- Checking an agent starts it, which downloads it the first time and can take a while.
- Gemini CLI is started with the login with a Google account selected, because it exits without a selected login. Google moved personal accounts to Antigravity in June 2026, so that login may be refused there.
- Antigravity is distributed as a binary, not through `npx`, and is not included yet.
- Touge declares that it supports terminal logins although it only shows the command. Agents that offer nothing else would otherwise offer no login at all.
