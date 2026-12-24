# Changelog

What changed in each version of Touge. Versions follow [semantic versioning](https://semver.org); before 1.0, any version may change how things work.

## Unreleased

### Added

- A message that starts with a slash lists the agent's own commands and completes the chosen one.
- An at sign in a message lists the task's files. The files that a message names are sent to the agent with it, and shown under the message.
- A list next to the message field has the modes that the agent offers, such as planning before it edits. It shows the mode that the agent is in, and changes it.
- The conversation shows what the agent thinks before it answers, closed until it is clicked.
- An image pasted into a message, or dropped on it, goes to the agent with the message: PNG, JPEG, GIF or WebP, at most 5 MB each and 8 in a message. The conversation shows the images under the message.
- Lists under the message field have the agent's model, the model's parameters, how much the agent thinks and how fast it answers, when the agent offers them. They show what the agent uses and change it, and a new task can choose them before its first message.
- The status bar shows how much of the agent's context the open task takes, and what its session has cost when the agent says so. The count changes color when the context is nearly full.
- The conversation shows where the agent made it shorter in its own context, with the summary that the agent kept, and the timeline marks the turn. An agent no longer has the details of what came before that point.
- The conversation shows what the agent tells you outside its messages, such as a limit that is near or a server it could not reach, where it came. A warning or a problem has a colored sign.
- An agent can ask you something while it works: a form in the conversation, with text, numbers, yes or no and lists to choose from. The task waits for you until you answer or refuse, and Touge notifies you as it does for a permission.
- The evidence of a change shows every plan that the agent has, not only one list of steps: a plan written as text is shown whole, with the file that the agent keeps it in. The conversation says where the agent wrote, changed or gave up a plan.
- The conversation shows the subagents that an agent hands work to, each as a block that opens to what happened in it. A permission or a question of a subagent is answered in its block, the list of what waits says which subagent asks, and the steps of a change say which subagent made them.
- An agent can ask you to go to a page, to sign in to a service or to allow access to it. The conversation shows the whole address, with the place it leads to in a stronger color, and the page opens in your browser only when you press the button. Touge opens pages over HTTPS only, or on this computer, and warns of a name that may pass for another.

### Changed

- The list of agents is a list of rows, with a sign for the ones that need the user. The ways to log in keep the agent's own names, under a label in the language of the interface.

### Fixed

- When a task's conversation cannot be read, the task says why. Before, it stayed empty.
- On macOS and Windows, whose disks do not tell `.git` from `.GIT`, the file editor could reach git's own folder under another case. It is refused in any case now, and also inside a repository within the task's folder.

## 0.5.0 (2026-12-05)

Files told apart at a glance, and releases that say what changed.

### Added

- A file has an icon before its name in the file tree, in the files that a task changed, in the search and above the open file: a drawing for a kind of file, or letters such as `TS` and `C#` for a language.

### Changed

- A release's text is now its version's part of this file, so the update notice in the About dialog says what changed. Before, every release had the same sentence.

## 0.4.0 (2026-12-04)

Knowing that there is a newer version.

### Added

- The version in the status bar changes color when a newer version is published, and the About dialog says which one it is and where its files are. Touge does not download or install it.
- "Look now" in the About dialog asks at once.

### Changed

- Touge now makes one request by itself: at most once a day, when it starts, it asks GitHub for the list of its public releases. The request carries nothing about you, your code or your copy of Touge. A checkbox in the About dialog turns it off.

### Fixed

- The text of the About dialog is no longer cut at the dialog's edge.

## 0.3.0 (2026-12-04)

The task's app inside Touge.

### Added

- The Run view shows the page of a web app next to its output, with its address, a button that loads it again and one that copies the address. Touge reads the address from what the run command prints.
- A repository can set its app's address with its commands, for a run command that prints none.
- The evidence of a review says whether the task's app is running and at what address, with a button that opens it.

### Security

- The preview only loads `localhost`, `127.0.0.1` and `[::1]`. A link to another site does not load, and the page cannot call Touge.

## 0.2.0 (2026-12-04)

The first minutes with Touge.

### Added

- The screen with no repository says what Touge does and lists the repositories that were opened before, with how many tasks wait for you in each. A repository can be taken out of the list, and its tasks are kept.
- The command palette opens a recent repository and closes the open one.
- A repository with no task shows three first steps where its tasks will be: connect the agent, set the commands, start a task.
- The new task screen says whether the chosen agent is connected, and offers its login there.

### Changed

- The agent of the next task is asked whether it is ready once in each launch, when the new task screen is shown. Before, an agent was only started by a task or by the agents dialog.

## 0.1.1 (2026-12-04)

Touge on Windows and Linux. Nobody has used it there yet: this version fixes what the code and the tests could show.

### Fixed

- **Windows:** agents start. Their command, `npx`, is a `.cmd` file there, and Touge only found `.exe` files.
- **Windows:** stopping an agent, a run command, the tests or the check also stops what they started.
- **Windows:** a repository's command with quotes in it reaches `cmd` as it was written.
- **Windows:** no console window opens for git, the agents and the commands.
- **Windows:** the terminal notices when its shell ends.

### Added

- When git or Node.js is not found, Touge says which one, what it is for and where to get it, instead of the system's error.

### Tests

- The tests of commands, runs, tests and the terminal run on Windows too, and undo is tested with Windows line endings.

## 0.1.0 (2026-12-04)

The first version with installers. It is a pre-release: Touge works from end to end, and it has been used on few repositories and with few agents.

### Tasks and agents

- A task is a request to an agent, with a branch and a git worktree of its own. Several tasks run at once.
- Agents speak the Agent Client Protocol: Claude, Codex and Gemini CLI from the ACP registry, or any other one set in `config.json`. Each uses your own account.
- A repository has its own setup, run, test and check commands and environment variables, kept on your computer.
- Notifications, and one list of what waits for you in every task: a question, a permission or a finished task.

### Review

- The changes of a task grouped by what the agent was doing, each with its reason, ordered by risk.
- Unified and side-by-side diffs, with syntax colors, the words that changed inside a line and more of the file on request.
- A timeline of the task's turns and of the edits between them. A review can show one turn, or what changed since the last request.
- A turn can be taken back and a change discarded without asking the agent.
- Comments on any line of a changed file, or on the whole file. They stay as threads with the agent's answers until you resolve them.
- The context of a change: what the agent was asked, and what it read, searched and ran before it made the change.

### Evidence

- Touge runs the repository's tests itself and shows its result apart from what the agent says.
- A check command, such as a type checker or a linter, becomes a list of problems by file and line, in a tab and in the diff.
- The run command starts the app from the task's worktree, and each task has a terminal there.

### Delivering

- Approving a task merges its branch into the repository's current branch, or opens a pull request with the GitHub CLI.
- The Branches view shows how each task stands next to the current branch, updates a task that is behind and deletes the folder and branch of a delivered task.

### The app

- The layout of an IDE: activity bar, sidebar, task tabs, resizable panels, a bottom panel and a status bar.
- A command palette and keyboard shortcuts.
- A file tree and an editor for small fixes, and a search in the task's files.
- English and Brazilian Portuguese.
- No account, no telemetry and no check for updates. Tasks and conversations are in a SQLite file on your computer.

### Known limits

- The installers are not signed, so macOS and Windows warn before the first run. The README says how to open the app.
- Touge has been built and used on macOS. On Windows and Linux it is built and tested by CI only.
