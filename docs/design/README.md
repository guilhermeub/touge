# Design reference

Visual references for Touge screens. These files are static mockups, not application code: use them as the target when building the real components.

## Files

| File | Screen | Roadmap |
|---|---|---|
| [`workspace.html`](workspace.html) | The whole window as an IDE shell: title bar, activity bar, sidebar, task tabs, review in three columns, bottom panel, status bar | M6 |
| [`review-screen.html`](review-screen.html) | Superseded by `workspace.html`. Review: tasks rail, changes grouped by intent, evidence panel | M3 |

Open an HTML file in a browser to see it. Each one is self-contained apart from Google Fonts.

`workspace.html` is the current target. The sections below describe `review-screen.html` and no longer apply where the two differ.

## Review screen layout

- **Top bar:** logo, repository and branch, agent status summary, language switcher, new task.
- **Left rail:** tasks grouped by state, in this order: needs you, ready for review, running, done.
- **Center:** task header (agent, branch, totals, test result) with "Request changes" and "Approve and merge". Below it, changes grouped by intent and ordered by risk. The riskiest unreviewed change is expanded: reason, diff, and a comment field that is sent back to the agent as an instruction.
- **Right panel:** evidence for the selected change: agent plan with the current step highlighted, tool calls, tests, and what is not covered.

## Tokens

| Token | Value | Use |
|---|---|---|
| Ground | `#0E1012` | App background, code background |
| Surface | `#15181C` | Cards, inputs, chips |
| Surface raised | `#1A1E23` | Selected task, secondary buttons |
| Border | `#23272D` | Dividers, card borders |
| Border strong | `#2E343B` | Inputs, buttons |
| Text | `#E6E8EB` | Body text |
| Text secondary | `#C9CED4` | Supporting text |
| Text muted | `#9AA1AA` | Labels, metadata |
| Line numbers | `#7F8791` | Diff gutters |
| Accent | `#F5A524` | Primary action, selection marker, logo |
| Attention | `#F5C56B` | "Needs you", high risk |
| Added | `#56C79A` on `rgba(63,182,139,0.14)` | Diff additions, passed tests |
| Removed | `#F08A75` on `rgba(229,103,79,0.16)` | Diff removals |

Additions and removals are never told apart by color alone: every diff line carries a `+` or `−` sign.

## Type

| Role | Family |
|---|---|
| Headings, wordmark | Space Grotesk 500/600 |
| Interface | Inter 400/500/600 |
| Code, paths, branches | JetBrains Mono 400/500 |

Base size is 14px. Controls are at least 44px tall.

## Rules for implementation

- Every UI string goes through i18n (en and pt-BR). Agent output and code are never translated.
- Use real `<button>`, `<a>`, `<input>` and `<select>` elements, as in the mockup.
- The layout wraps: the rail and the evidence panel stack under the center column on narrow windows.
