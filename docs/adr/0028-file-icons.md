# ADR 0028: File icons

- **Status:** accepted
- **Date:** 2026-12-05

## Context

A list of files was a list of names in one color. Telling a configuration file from a source file meant reading each extension, in the file tree and most of all in the files that a task changed, which is where a review starts. Editors solve this with a set of icons, one for each language and tool, each in its brand's color.

Touge's interface is monochrome: color is for the diff, for tests and for what needs the user, with one exception, the four colors of the code's syntax (ADR 0010). Its only icon set is Lucide, which has no drawings of languages.

## Decision

1. **A file has a small icon before its name**, chosen from its name alone: first the whole name, such as `Dockerfile` or `pnpm-lock.yaml`, then what follows its last dot. Nothing is read from the file.
2. **A drawing for a kind, letters for a language.** Kinds of file get a Lucide drawing: braces for data and configuration, a page for text, a terminal for scripts, a database, an image, a lock for lock files. A programming language gets one or two letters, such as `TS`, `RS` and `C#`, drawn as text. No brand's logo is used.
3. **Four families, the four syntax colors.** Code takes the keyword color, data and configuration the literal color, text and markup the function color, and everything else the comment color. This is a second exception to the rule about color, and it adds no color to the interface.
4. **A file that Touge does not know gets the plain file icon**, in the comment color. The table is one file, `src/fileIcons.ts`, and a missing kind is one line there.
5. **Where a file is named in a list or a header:** the file tree, the files that the task changed, the files of a search's results and the header of the open file. Folders keep their arrow. Paths inside the diff and the conversation have none.
6. **The icon is decoration.** It is hidden from screen readers, because the name next to it says the same and more.
7. **No new dependency.**

## Consequences

- A kind of file is seen without reading its name, and the same kind looks the same everywhere.
- The list of changed files now has two things in color, the icons and the counts of the diff. The icons use the syntax colors, which are not the diff's, so that neither is read as the other.
- Languages are told apart by their letters and not by their color: every language is blue. That is less than an editor's icon set gives.
- Letters at this size are hard to read on a screen of low density.
- A file is judged by its name: a `.h` of C++ is shown as C, and a script with no extension gets the plain icon.
