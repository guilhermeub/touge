# Touge

> **touge** (峠, pronounced *toh-geh*): a Japanese mountain pass. Narrow, winding roads where technique beats horsepower.

Touge is a lightweight, open source desktop environment for working with AI coding agents. It is built around the part of the job that agents did not make faster: **reviewing what they wrote.**

**Status:** pre-alpha. Early builds for macOS, Windows and Linux are on the [releases page](https://github.com/guilhermeub/touge/releases); see [Installing](#installing). This repository is being built in public from the first commit.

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

## Planned architecture

| Layer | Choice |
|---|---|
| Shell | [Tauri](https://tauri.app) (Rust + webview) |
| UI | React + TypeScript |
| Diff | Plain HTML |
| Editor | CodeMirror 6 |
| Terminal | xterm.js with a PTY in Rust |
| Agents | ACP over stdio, one process per worktree |
| Storage | Local SQLite: tasks, steps, changes, evidence |

## Roadmap

- [x] **M1: Shell.** Open a repository and talk to one agent over ACP.
- [x] **M2: Tasks.** Create a task with its own worktree; task list with live status.
- [x] **M3: Review.** Diff grouped by agent step; inline comments sent back to the agent as instructions.
- [x] **M4: Ship.** Merge or open a pull request from a reviewed task.
- [ ] **M5: Dogfood.** Build Touge using Touge.
- [x] **M6: IDE shell.** The layout of an IDE: title bar, activity bar, sidebar, task tabs, resizable panels and a status bar. No new features.
- [x] **M7: Commands.** A working command palette and keyboard shortcuts.
- [x] **M8: Code.** Syntax highlighting, a file editor and an interactive terminal.
- [x] **M9: Evidence.** Touge runs the tests itself and tells its own check from what the agent says.
- [x] **M10: Attention.** Notifications, one list of what waits for the user in every task, and marks on tasks that changed unseen.
- [x] **M11: Search.** Search in the open task's files, and create, rename and delete files from the file tree.
- [x] **M12: Diff.** Unified and side-by-side diffs, the words that changed inside a line, and more of the file around a change.
- [x] **M13: Timeline.** The turns of a task and the edits between them, and a review of only one of them or of what changed since the last request.
- [x] **M14: Undo.** Take a turn back from the task's files, or discard one change of the review, without asking the agent.
- [x] **M15: Comments.** A review comment stays after it is sent, with the agent's answer under it, until the user resolves it.
- [x] **M16: Context.** What the agent read, searched and ran before it made a change, and the files it changed with no recorded read.
- [x] **M17: Review.** Comments on lines that the task left alone and on whole files, and a review that reads the files again when the user comes back to it.
- [x] **M18: Problems.** A check command of the repository, a type checker or a linter, whose output becomes a list of problems by file and line, shown in a tab and in the diff.
- [x] **M19: Branches.** How each task's branch stands next to the branch it goes to, an update of a task that is behind, and the cleanup of delivered tasks.
- [x] **M20: Release.** Checks on every pull request on macOS, Linux and Windows, installers built when a version tag is pushed, and the version in the app.
- [x] **M21: Other systems.** Windows and Linux: starting and stopping agents and commands the way Windows does, the tests on the three systems, and a message when git or Node.js is missing.
- [x] **M22: First run.** Recent repositories and what Touge does on the first screen, first steps in a repository with no task, and whether the agent is connected before a task starts.
- [x] **M23: App preview.** The page of a task's web app inside Touge, next to its output, limited to local addresses, and whether the app runs in the evidence of a review.
- [x] **M24: Updates.** A mark on the version when a newer one is published, what it is in the About dialog, and a switch that stops Touge from asking.
- [x] **M25: Release notes.** A release's text is its version's part of the changelog, read by a script, and a version with no notes fails the checks.
- [x] **M26: File icons.** An icon before each file's name, a drawing for a kind of file or a language's letters, in the four colors of the code's syntax.
- [x] **M27: Asking.** The agent's own commands after a slash, files pointed to with an at sign, the agent's modes next to the message, and what the agent thinks in the conversation.
- [x] **M28: Images.** Images pasted or dropped into a message, kept as files next to the conversation and sent to an agent that takes them.
- [x] **M29: Models.** The agent's model, its parameters and how much it thinks, as lists under the message, changed while it runs or chosen before a task starts.
- [x] **M30: Usage.** How much of the agent's context a task takes and what its session has cost, in the status bar, with a warning when the context is nearly full.
- [x] **M31: Compaction.** Where the agent made the conversation shorter in its own context, in the conversation and in the timeline, with the summary that it kept.
- [x] **M32: Notices.** What the agent tells the user outside its messages, such as a limit that is near, in the conversation where it came.
- [x] **M33: Questions.** What the agent asks the user while it works, as a form in the conversation that the task waits for.
- [x] **M34: Plans.** Every plan that the agent has, as steps or as the text it wrote, in the evidence of a change.
- [x] **M35: Subagents.** The sessions that the agent hands work to, each as a block in the conversation, with what they ask and what they changed.
- [x] **M36: Questions by link.** A page that the agent asks the user to go to, shown with where it leads, and opened in the browser only when the user agrees.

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

Each task has its own branch, named `task/...`, and its own git worktree in `~/.touge/worktrees`, where its agent runs. A new worktree starts from your current commit. It does not include uncommitted changes or files ignored by git, such as `.env` and `node_modules`. Deleting a task deletes its worktree and branch.

Approving a task merges its branch into the branch that is checked out in your repository, or opens a pull request. Pull requests need the [GitHub CLI](https://cli.github.com), logged in with `gh auth login`.

A repository can have a setup command, a run command, a test command and environment variables, set under "Commands". The setup command runs in each new worktree before the agent starts, for example `pnpm install`. The run command starts the app from a task's worktree, so that you can try a change before you approve it. The test command lets Touge check a task itself: the review shows its result apart from what the agent says about its tests. Touge keeps them on your computer and never reads commands from the repository.

A development build keeps its own data: its folder ends in `.dev`, its worktrees go to `~/.touge/dev-worktrees` and its window says "Touge (dev)". This way an installed Touge can be used to work on Touge.

## Building in public

Decisions, progress and dead ends are documented here as they happen. Architecture decisions live in [`docs/adr`](docs/adr) as short records. Issues and milestones are the roadmap.

Feedback and ideas are welcome: open an issue.

## License

[MIT](LICENSE)
