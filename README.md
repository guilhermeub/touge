# Touge

> **touge** (峠, pronounced *toh-geh*): a Japanese mountain pass. Narrow, winding roads where technique beats horsepower.

Touge is a lightweight, open source desktop environment for working with AI coding agents. It is built around the part of the job that agents did not make faster: **reviewing what they wrote.**

**Status:** pre-alpha. Nothing to install yet. This repository is being built in public from the first commit.

## Why

We don't write code the way we used to. Agents write most of it, and our time goes to delegating, following along and reviewing. Editors organized around a file tree and a text buffer were designed for a different job.

Running several agents in parallel is a solved problem. Deciding whether to trust what they produced is not. An agent can write a thousand lines faster than you can read a paragraph, and its reasoning is usually thrown away instead of being attached to the change. The reviewer is left to reconstruct why each line exists.

Touge starts from that problem.

## Principles

1. **The task is the unit of work, not the file.** Each task gets an agent, an isolated git worktree and a branch.
2. **Review is the main screen.** Changes are grouped by what the agent was trying to do, linked to the step that produced them, and ordered by risk.
3. **Every change carries its why.** The agent's plan, tool calls and evidence (tests run, logs, previews) stay attached to the diff.
4. **Attention is managed.** Several agents can run at once; you only see what needs you: a question, an approval, or a finished task.
5. **Verification is built in.** Each task has its own terminal and app preview.
6. **The editor is secondary.** It is there for small fixes and navigation, not as the center of the app.
7. **Agent agnostic.** Touge talks to agents through the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). Bring your own agent and your own subscription.
8. **Light and local.** No account, no cloud sync, no telemetry. Your code stays on your machine.

## Non-goals

- Not a full code editor or a VS Code replacement.
- No extension marketplace.
- No built-in agent or model. Touge orchestrates agents; it does not implement one.
- No accounts, billing or hosted service.

## Planned architecture

| Layer | Choice |
|---|---|
| Shell | [Tauri](https://tauri.app) (Rust + webview) |
| UI | React + TypeScript |
| Editor and diff | CodeMirror 6 |
| Terminal | xterm.js with a PTY in Rust |
| Agents | ACP over stdio, one process per worktree |
| Storage | Local SQLite: tasks, steps, changes, evidence |

## Roadmap

- [ ] **M1: Shell.** Open a repository and talk to one agent over ACP.
- [ ] **M2: Tasks.** Create a task with its own worktree; task list with live status.
- [ ] **M3: Review.** Diff grouped by agent step; inline comments sent back to the agent as instructions.
- [ ] **M4: Ship.** Merge or open a pull request from a reviewed task.
- [ ] **M5: Dogfood.** Build Touge using Touge.

## Building in public

Decisions, progress and dead ends are documented here as they happen. Architecture decisions live in [`docs/adr`](docs/adr) as short records. Issues and milestones are the roadmap.

Feedback and ideas are welcome: open an issue.

## License

[MIT](LICENSE)
