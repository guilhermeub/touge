# Touge

[![check](https://github.com/guilhermeub/touge/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/guilhermeub/touge/actions/workflows/check.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> **touge** (峠, pronounced *toh-geh*): a Japanese mountain pass. Narrow, winding roads where technique beats horsepower.

Touge is a lightweight, open source desktop environment for working with AI coding agents. It is built around the part of the job that agents did not make faster: **reviewing what they wrote.**

![The review of a task: its changes grouped by intent, the diff of one of them with its reason, and the evidence for it, with the tests that Touge ran](docs/images/review.png)

*A review, on a sample repository with a scripted agent. On the left, the changes grouped by what the agent was doing. On the right, the evidence: tests that Touge ran itself, apart from what the agent says about them.*

**Status:** pre-alpha. Early builds for macOS, Windows and Linux are on the [releases page](https://github.com/guilhermeub/touge/releases); see [Installing](#installing). This repository is being built in public from the first commit.

## What it does

- **Tasks.** Each task has an agent, a branch and a git worktree of its own, so several agents work at once and none touches your files.
- **Review.** Changes are grouped by intent, with the reason and the risk of each. Comments on lines go back to the agent as instructions, and a change or a whole turn can be undone without asking it.
- **Evidence.** Touge runs the repository's tests and its type checker or linter in the task's worktree, and tells its own result from the agent's claim. A result about older files is marked as such.
- **Attention.** One list has every permission, question and finished task that waits for you.
- **Delivery.** An approved task is merged into your branch or becomes a pull request, and only if its files are still the ones that you reviewed.
- **Agents.** Claude, Codex, Gemini CLI, or any other that speaks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP).

The [roadmap](docs/roadmap.md) has every milestone, and the [changelog](CHANGELOG.md) what changed in each version.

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
8. **Light and local.** No account, no cloud sync, no telemetry. Your code stays on your machine. The one request Touge makes by itself asks whether there is a [newer version](#installing), and it can be turned off.

## Non-goals

- Not a full code editor or a VS Code replacement.
- No extension marketplace.
- No built-in agent or model. Touge orchestrates agents; it does not implement one.
- No accounts, billing or hosted service.

## Architecture

| Layer | Choice |
|---|---|
| Shell | [Tauri](https://tauri.app) (Rust + webview) |
| UI | React + TypeScript |
| Diff | Plain HTML |
| Editor | CodeMirror 6 |
| Terminal | xterm.js with a PTY in Rust |
| Agents | ACP over stdio, one process per worktree |
| Storage | Local SQLite: tasks, steps, changes, evidence |

The Rust side, in `src-tauri/src`, owns everything that lasts or touches the system: agents, git, processes, files and the database. The interface, in `src`, draws what it is sent and asks for changes through the commands in [`src/backend.ts`](src/backend.ts).

| Where | What |
|---|---|
| [`tasks.rs`](src-tauri/src/tasks.rs) | The life of a task, from its first message to its merge |
| [`agent/`](src-tauri/src/agent) | The agent's process and its ACP session |
| [`review.rs`](src-tauri/src/review.rs) | What a task changed, and which step of the agent changed it |
| [`worktree.rs`](src-tauri/src/worktree.rs), [`ship.rs`](src-tauri/src/ship.rs) | Worktrees and snapshots; merges and pull requests |
| [`tester.rs`](src-tauri/src/tester.rs) | The tests and checks that Touge runs itself |
| [`src/review.ts`](src/review.ts), [`src/conversation.ts`](src/conversation.ts) | The logic behind the two main screens, apart from React and tested without it |

Each decision, with its reasons and what it costs, is a short record in [`docs/adr`](docs/adr). Good ones to start with: [review first](docs/adr/0001-review-first-acp-tauri.md), [verified tests](docs/adr/0011-verified-tests.md), [undoing changes](docs/adr/0016-undoing-changes.md) and [the app preview](docs/adr/0025-app-preview.md).

## Installing

Download the file for your system from the [releases page](https://github.com/guilhermeub/touge/releases):

| System | File |
|---|---|
| macOS, Apple Silicon | `.dmg` ending in `aarch64` |
| macOS, Intel | `.dmg` ending in `x64` |
| Windows | `-setup.exe`, or the `.msi` |
| Linux | `.AppImage`, or the `.deb` for Debian and Ubuntu |

Touge also needs git, and [Node.js](https://nodejs.org) 22 or newer to download and run the agents. Pull requests need the [GitHub CLI](https://cli.github.com).

**The builds are not signed.** Touge has no Apple or Microsoft certificate yet, so each system warns before it opens the app for the first time:

- **macOS:** open Touge once, and close the warning. Then go to System Settings, Privacy & Security, and choose "Open Anyway" next to the line about Touge. If macOS says that the app is damaged, run `xattr -dr com.apple.quarantine /Applications/Touge.app` in a terminal.
- **Windows:** in the SmartScreen warning, choose "More info" and then "Run anyway".
- **Linux:** make the AppImage executable with `chmod +x`, or install the `.deb` with `sudo apt install ./<file>.deb`.

Touge tells you when there is a newer version: "v" and the version, in the status bar, changes color, and the dialog it opens says which version it is. For that, at most once a day when it starts, Touge asks GitHub for the list of this repository's public releases. The request carries nothing about you, your code or your copy of Touge, and the same dialog turns it off. Touge does not install the update. To update it, download the new version and install it over the old one; [`CHANGELOG.md`](CHANGELOG.md) says what changed. "v" and the version, in the status bar, shows which one you have.

## Running from source

You need [Rust](https://rustup.rs), Node.js 22 or newer, [pnpm](https://pnpm.io), git and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```sh
pnpm install
pnpm tauri dev
```

[`CONTRIBUTING.md`](CONTRIBUTING.md) has the checks that a change must pass.

### Agents

Each new task picks its agent: Claude, Codex (with a ChatGPT subscription) or Gemini CLI. They come from the [ACP registry](https://agentclientprotocol.com/get-started/registry) at fixed versions, and `npx` downloads one the first time it is used. "Agents" shows whether each one is connected and starts its login. Every agent uses your own account, and Touge keeps no credentials.

To add another ACP agent, or one that needs an API key in its environment, create `config.json` in the app's configuration folder (on macOS, `~/Library/Application Support/io.github.guilhermeub.touge`):

```json
{
  "agent": {
    "command": "my-agent",
    "args": ["--acp"],
    "env": {}
  }
}
```

### Tasks and commands

Each task has its own branch, named `task/...`, and its own git worktree in `~/.touge/worktrees`, where its agent runs. A new worktree starts from your current commit. It does not include uncommitted changes or files ignored by git, such as `.env` and `node_modules`. Deleting a task deletes its worktree and branch.

Approving a task merges its branch into the branch that is checked out in your repository, or opens a pull request. Pull requests need the [GitHub CLI](https://cli.github.com), logged in with `gh auth login`.

A repository can have a setup command, a run command, a test command and environment variables, set under "Commands". The setup command runs in each new worktree before the agent starts, for example `pnpm install`. The run command starts the app from a task's worktree, so that you can try a change before you approve it. The test command lets Touge check a task itself: the review shows its result apart from what the agent says about its tests. Touge keeps them on your computer and never reads commands from the repository.

A development build keeps its own data: its folder ends in `.dev`, its worktrees go to `~/.touge/dev-worktrees` and its window says "Touge (dev)". This way an installed Touge can be used to work on Touge.

## Building in public

Decisions, progress and dead ends are documented here as they happen: decisions in [`docs/adr`](docs/adr), milestones in the [roadmap](docs/roadmap.md) and the pull request of each one.

Feedback and ideas are welcome: open an issue. A security problem has [its own way in](SECURITY.md).

## License

[MIT](LICENSE)
