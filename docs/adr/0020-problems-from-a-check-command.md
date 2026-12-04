# ADR 0020: Problems from a check command

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Touge ran the repository's tests itself (ADR 0011), but knew nothing else about the code of a task. A type error or a lint warning on a line that the agent wrote was found only if the tests happened to hit it, or if the user opened a terminal.

An editor finds these with a language server for each language. That is a process per language to install, start and keep alive, and a protocol to speak, for an app whose user reads changes and does not write them.

## Decision

1. **A fourth command of the repository: check.** Next to setup, run and test (ADR 0006): a type checker or a linter, such as `pnpm exec tsc --noEmit`, `cargo clippy` or `ruff check`. One command, set by the user and kept in Touge's data.
2. **Touge reads the problems out of what the command prints.** It knows the places that most checkers share: `file:line:col: message`, `file(line,col): message`, the `--> file:line:col` under a message of rustc, and ESLint's `line:col  error  message` under a file's name. A place counts only if it names a file of the task's folder, so that other text with colons and numbers is not taken for one. A problem is an error unless the checker calls it a warning.
3. **What is in no known format stays in the output**, which the tab also shows. If the command fails and no place was read, the tab says so and shows the output.
4. **It runs on request**, from the tab and from the command palette, like the tests on request. It uses the runner of the tests, and the result is kept per task with the snapshot it ran on. When the files change, it is out of date: the list stays, with a warning, and the diff stops showing it, because the lines may have moved.
5. **The Problems tab** of the bottom panel has the count in its title. The problems on lines that the task added or changed come first. The others, which already existed or are outside the change, are collapsed under them. A click opens the file at the line.
6. **In the diff**, a line with a problem has a mark and the message under it. The problem is not a comment: a button under it makes a comment with the message, which the user sends to the agent with the others (ADR 0017).
7. **Approve warns** about errors on lines that the task changed, and does not block, like the other warnings there.
8. **Errors are red and warnings are the attention yellow.** These are the colors of failures and of what needs the user, so the interface gets no new color.
9. **No language server and no new dependency.** The formats are read by hand, without a regular expression library.

## Consequences

- Any language with a command-line checker works, with nothing to install but what the repository already uses.
- Touge shows what the command found when it ran, not what is true while the user types. Problems in the editor of the Files view are not part of this.
- A checker with a format of its own shows no problems until Touge learns the format. Its output is still there.
- A checker that prints places relative to another folder, as some do in a workspace with several packages, has those places left out, because they name no file of the task's folder.
- A problem is on a changed line only if the checker points at that exact line. An error caused by the change but reported elsewhere is listed with the others.
- One check command per repository. Automatic fixes and running the check after each turn are not part of this.
