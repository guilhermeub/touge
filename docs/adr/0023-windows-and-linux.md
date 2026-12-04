# ADR 0023: Windows and Linux

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Version 0.1.0 has installers for Windows and Linux (ADR 0022), and Touge had only been run on macOS. CI builds and tests it on the three systems, but the tests that start a shell, a command or a terminal were marked as Unix only, so on Windows they showed nothing.

Reading the code found what could not work there. An agent is started as `npx`, which on Windows is the file `npx.cmd`, and a program is only found by its name when it is an `.exe`. Stopping an agent or a command signals its process group, and Windows has none: only the first process ended. A repository's command went to `cmd` quoted in the way other programs read, which `cmd` does not. A windowed app that starts a console program gets a console window for each one.

Nobody on the project has a Windows or a Linux machine.

## Decision

1. **Touge finds the agent's program itself on Windows**, in the folders of `PATH` with the extensions of `PATHEXT`, as a shell would. A name without an extension is never the file without one: npm puts a script for other shells next to `npx.cmd`.
2. **A tree of processes ends with `taskkill /T /F`**, which comes with Windows. Unix keeps its process groups, with a signal first and a kill after a moment. Windows has no such moment: the processes are ended at once.
3. **A repository's command reaches `cmd` as it was written**, after `/S /C` and between two quotes, which is how `cmd` takes a whole line.
4. **Nothing that Touge starts opens a window**: git, the GitHub CLI, the agents and the commands are created without a console window.
5. **The terminal closes its side when the shell ends.** On Windows the reading of a pseudoconsole ends only then, so the end of the shell was never seen.
6. **The tests run on the three systems.** A test that starts a shell has a line for `sh` and a line for `cmd`. A test stays Unix only when what it tests is: symbolic links and executable hooks.
7. **Line endings are git's business.** With `core.autocrlf`, files have CRLF and the repository has LF, and undo applies patches through git, which converts. A test keeps that true. Touge does not set or change the option.
8. **Missing git or Node.js is said in words.** Touge looks for both when it opens and when its window gets the focus, with the same `PATH` it gives to what it starts. The GitHub CLI is still asked for only when a pull request is opened.
9. **What CI shows is what is claimed.** The window, the interactive terminal, notifications and a real agent on Windows and Linux are not verified until a person uses them, and the changelog says so.
10. **No new dependency.**

## Consequences

- An agent, a run command and the tests can start and stop on Windows, as far as tests can tell.
- A program on Windows gets no chance to end by itself: its work in progress is lost when the user stops it.
- A custom agent whose command is a `.cmd` or a `.bat` file is started through `cmd`, and Rust refuses arguments that `cmd` could read as commands.
- The check for git and Node.js runs each time the window gets the focus. It reads folders and starts nothing.
- A user who installs Node.js with a version manager that only works inside an interactive shell may be told it is missing on Windows, where Touge does not read the shell's `PATH`.
- Linux has had no change of its own: it shares the Unix code that macOS uses, and its window, tray and notifications are as untried as before.
