# ADR 0010: Code in color, an editor and a terminal

- **Status:** accepted
- **Date:** 2026-12-04
- **Supersedes:** item 6 of [ADR 0006](0006-working-on-touge-with-touge.md)

## Context

A review often ends with a small fix: a name, a missing check, a command to try. Until now that meant leaving Touge. The diff was plain text, files could not be opened, and the bottom panel only showed what the run command printed. ADR 0001 already named CodeMirror 6 for the editor and xterm.js with a PTY in Rust for the terminal.

## Decision

1. **CodeMirror 6 for the editor, and its parsers for the diff.** The diff stays plain HTML. Each hunk is parsed with the language of its file, the removed lines apart from the others, so that both sides are whole code. A hunk is a piece of a file, so a string or comment that started before it can be colored wrong.
2. **Four syntax colors, the ones in the design.** Keywords, functions, literals and comments. This is an exception to the rule that color is for the diff, for tests and for what needs the user. Everything else in the code keeps the text color. The editor and the diff use the same four.
3. **Ten languages, loaded with the app.** TypeScript and JavaScript with JSX, Rust, JSON, CSS, HTML, Markdown, Python, Go, SQL and YAML. Other files are plain text. No language server.
4. **The editor works on the task's worktree, and nothing else.** The backend lists the files that git tracks or would track, and refuses any path that leaves the worktree or enters `.git`, also through a symbolic link. It does not open files over 2 MiB or files that are not UTF-8 text.
5. **Saving never overwrites what the editor did not read.** A file is read with a hash of its contents. Saving sends that hash back, and is refused if the file on disk is different now. The user then reads the file again. This is what makes it safe to edit while the agent works.
6. **One file open at a time.** Opening another one with changes not saved asks first. A hand edit is a change like any other: after saving, the review reads the worktree again and shows it under the changes that no step of the agent explains.
7. **One terminal per task, on a PTY.** It runs the user's login shell in the task's worktree, with the repository's variables. It ends when the task is deleted and when Touge closes. Closing the panel or changing views keeps it. This replaces "output, not a terminal" in ADR 0006: the run command's output stays, as the other tab of the panel.
8. **The terminal belongs to the user, not to the agent.** The agent's commands still go through its own process and its permission requests. Nothing that the user types or sees in the terminal is sent to the agent or stored.
9. **In the terminal, Ctrl is the shell's.** Outside macOS the shortcuts of ADR 0009 use Ctrl, so they do not run while the terminal has the keyboard. On macOS they use ⌘ and keep working.

## Consequences

- The app's script grew to about 1 MB, most of it parsers. Loading languages on demand is possible later.
- What a program prints in the terminal has the colors that the program chose. The rule about color is for Touge's own interface.
- No search across files, and files cannot be created, renamed or deleted from Touge. The terminal does that for now.
- The terminal's screen is kept in memory only. Restarting Touge starts a new shell.
- The terminal on Windows uses ConPTY through `portable-pty` and has not been tried.
