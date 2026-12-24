# Roadmap

Each milestone is one pull request, and most have an [ADR](adr) with the reasons.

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
