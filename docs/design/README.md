# Design reference

Visual references for Touge screens. These files are static mockups, not application code: use them as the target when building the real components.

## Files

| File | Screen | Roadmap |
|---|---|---|
| [`workspace.html`](workspace.html) | The whole window as an IDE shell: title bar, activity bar, sidebar, task tabs, review in three columns, bottom panel, status bar | M6 |
| [`review-screen.html`](review-screen.html) | Superseded by `workspace.html`. Review: tasks rail, changes grouped by intent, evidence panel | M3 |

Open an HTML file in a browser to see it. Each one is self-contained apart from Google Fonts.

`workspace.html` is the current target. `review-screen.html` is kept only to show where the design came from.

## Workspace layout

- **Missing programs:** when git or Node.js is not found, a line under the title bar says which, what for and where it comes from, in the color of what needs the user.
- **No repository open:** the tagline, three numbered lines on what Touge does, the button that opens a repository, and the repositories that were opened before. Each is a row with its name, its path in the code font, and how many tasks wait for the user, in the attention color, or how many it has. A button at the end of the row takes it out of the list.
- **Title bar (40px):** logo, wordmark, the search field in the center, which opens the command palette, how many agents run, and a button that lists what waits for the user in every task. On macOS it leaves 84px for the window buttons.
- **Activity bar (46px):** what the sidebar shows, tasks, search or branches, then the settings at the bottom.
- **Sidebar (262px):** tasks grouped by state, in this order: needs you, ready for review, running, done. Below them, the files that the open task changed. A repository with no task has three numbered first steps in their place, each a row with its state as a word and a line under it. In its place, the search in the open task's files: the field with its options, then the lines that match under their files. Or the branches: the repository's current branch, where approved tasks go, and each task's branch under it, with how far it is behind and ahead, its conflicts and its pull request. A task that is behind is updated from there, and the folder and branch of a delivered task are deleted from there.
- **Task tabs (34px):** the open tasks.
- **Task bar (40px):** the view switch (Review, Conversation, Files, Run), the branch and its target, the totals, and the task's actions.
- **Message field:** the text, and to its right the agent's modes as a list (at most 180px) above the button that sends. A slash at the start of the message opens the agent's commands above the field, each a row (28px) with its name in the code font and what it does in the muted color. An at sign opens the task's files the same way, each with its icon, its name and its folder. Arrows choose, Enter or Tab completes, Escape closes. Images that were pasted or dropped wait in a row under the field, each 56px tall with a round button on its corner that removes it. A reason why an image was not attached is a line above the field, in the color of what needs the user. The agent's model and its other settings are lists in a row under the field, styled as the list of modes and showing only the current value; an agent that is not running shows each setting's name instead.
- **Conversation:** the user's messages on the right, with its images under its text, 56px tall until one is clicked, and then the files that it points to, in the code font with their icons. What the agent thinks is one muted line that opens with a click. Where the agent made the conversation shorter in its own context, a line in the muted color says so, and opens the summary that the agent kept with a click. What the agent tells the user outside its messages is a row with a 14px sign, the title in weight 600 and the rest under it in the muted color. The sign has the attention color for a warning and the color of removed lines for a problem. A question of the agent is a box with the border in the attention color, like a tool call that waits: the agent's name, its message, one field under the other (320px at most) with its description or what is wrong in the color of removed lines, and the buttons that answer and refuse. Answered, the box has the ordinary border and lists what was answered. A question that sends the user to a page has, in place of the fields, a muted line that says what is asked and the whole address in a box with the ordinary border: the code font at 12px in the muted color, with the host in the text color and weight 600. The address is text and never a link. A warning about the host's name is under it in the attention color, and the buttons open the page in the browser or refuse. Answered, it keeps the address and says in the muted color what the user did and whether the agent said that it is done. Where the agent wrote, changed or gave up a plan, a line in the muted color says so. In the evidence, each plan has its own heading: steps as a list, and a plan written as text in the interface's font with its line breaks, 360px tall at most, with the path of its file under it in the code font. A subagent is a box with the ordinary border, as wide as the conversation's text: its title and, in the muted color, what it is doing. It opens with a click, and by itself while something in it waits for the user. Open, it has its description in the muted color and what happened in it behind a line on the left, with its own subagents as boxes inside. A message between two of the agent's sessions has who sent it, and to whom, in a small muted line above its text. In the list of what waits, a small muted line under the task says which subagent asks, and a step of a change has the subagent's name after it in the muted color.
- **New task:** the question, where the agent works, the agent with a word for whether it is connected, and the field. An agent that is not connected has a box above the field with the reason and its login.
- **Review:** three columns. The changes by intent with the review's progress (260px), the diff of the chosen change with its reason, unified or side by side, and the evidence for it (280px), which ends with whether the task's app runs, its address and a button that opens the Run view. The evidence shares its panel with the timeline and the context. The timeline has the task's turns, newest first, and what changed outside them, which includes what came from the repository's branch in an update. The context has what the agent was asked, and what it read, searched and ran, in the turns that made the chosen change. Choosing one shows only that part in the diff. A part can be undone from there, and a change can be discarded from the diff; both ask first. A comment is on a line of the diff, on a line around it that the task left alone, or on a whole file, from a button above the file's first lines. It stays there after it is sent, as a thread: the agent's answer, the user's replies and a word for its state. A resolved one is a single line. Lines with comments are shown without asking for them. A line with a problem from the check has a mark, red for an error and yellow for a warning, and the message under it, with a button that makes a comment of it. In the timeline, a turn in which the agent made its context shorter has a line under it that says so (11px, muted).
- **Run:** what the task's app prints. While the app runs and Touge knows its local address, the output keeps a column on the left (380px, resizable) and the app's page takes the rest, under a bar (34px) with a button that loads it again, the address and a button that copies it. The page is on white, whatever the theme.
- **Files:** the task's files as a tree (240px), where files are created, renamed and deleted, and an editor for one of them.
- **Bottom panel (168px):** five tabs: what the task's app prints, the task's tests, the problems that the repository's check command found, the agent's steps and a terminal in the task's worktree. The problems on lines that the task changed come first, and each opens its file at the line.
- **Status bar (24px):** branch, agent, what the agent is doing, the tokens in the agent's context of those it holds and the session's cost when the agent says them, the cursor position and the code's language while a file is open, the interface language, and the version, which opens a dialog about Touge. The version takes the attention color when a newer one is published; the dialog then says which, with the address of its files, and always has the checkbox that stops Touge from asking. The count of tokens takes the attention color from four fifths of the context on.

The sidebar, the changes, the evidence, the file tree and the bottom panel can be resized.

## Tokens

| Token | Value | Use |
|---|---|---|
| Ground | `#1B1B1D` | Window background, code, inputs |
| Surface | `#232325` | Bars, sidebar, evidence panel, dialogs |
| Hover | `#2E2E31` | Pointer over a control, chosen change |
| Selected | `#38383C` | Selected row, chosen view |
| Raised | `#2A2A2D` | Comments in the diff |
| Border | `#303033` | Dividers |
| Border strong | `#3D3D41` | Inputs, buttons |
| Text | `#E4E4E6` | Body text |
| Bright | `#FFFFFF` | Selected text |
| Text secondary | `#C4C4C8` | Supporting text |
| Text muted | `#98989F` | Labels, metadata |
| Line numbers | `#86868E` | Diff gutters |
| Accent | `#F5A524` | Primary action, selection marker, logo |
| Attention | `#E8C547` | "Needs you", high risk, not covered |
| Added | `#56C79A` on `rgba(63,182,139,0.14)` | Diff additions, passed tests, reviewed |
| Removed | `#F08A75` on `rgba(229,103,79,0.16)` | Diff removals, failures |
| Keyword | `#7FB4FF` | Code: keywords and built-in types |
| Function | `#8BD5E0` | Code: functions, classes and macros |
| Literal | `#E6C08A` | Code: strings, numbers and other literals |

## Type and sizes

| Role | Family |
|---|---|
| Interface | The system's font: San Francisco, Segoe UI, then Inter |
| Code, paths, branches | IBM Plex Mono 400/500 |

The interface is 12.5px. Labels are 11px at weight 600. Code is 11.5px, and 12px on 20px lines in the diff. Rows are 28px tall, file rows 24px, buttons 26px.

## Rules for implementation

- The interface is gray. Color is for the diff, for tests and for what needs the user. Code is the one exception: keywords, functions, literals and comments have the four colors of the mockup, in the diff and in the editor (ADR 0010). File icons are the other: a 14px mark before a file's name, a Lucide drawing or a language's letters in 8.5px bold, in the same four colors, one for each family of file (ADR 0028).
- No colored chips and no uppercase labels. A state is a word, with a color only when the rule above gives it one.
- Nothing is told apart by color alone: diff lines carry a `+` or `−` sign, and task states have different marks.
- Every UI string goes through i18n (en and pt-BR). Agent output and code are never translated.
- Use real `<button>`, `<a>`, `<input>` and `<select>` elements, as in the mockup.
- Icons come from Lucide. The logo is the only drawing of our own.
