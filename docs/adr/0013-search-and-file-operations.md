# ADR 0013: Searching a task's files, and creating, renaming and deleting them

- **Status:** accepted
- **Date:** 2026-12-04
- **Amends:** [ADR 0009](0009-commands-and-shortcuts.md), on shortcuts with Shift

## Context

A review raises questions that the diff does not answer: where else is this function called, did the agent leave another copy of this text. Until now the only search was inside the file open in the editor. A small fix also sometimes needs a file that does not exist yet, or one fewer, and that meant the terminal. The README says that the editor is secondary: there for small fixes and navigation.

## Decision

1. **The search is `git grep` in the task's worktree.** It searches the files that git tracks or would track, so it respects `.gitignore` and never enters `.git`. Git is already required, so this adds no dependency and no index to keep.
2. **Only the open task is searched.** Each task has its own files. Searching every task, or the repository outside a task, is left out.
3. **The search lives in the sidebar, in place of the tasks.** The activity bar switches between the two. It is not a fifth view of the task, so the review stays on screen next to the results.
4. **The results are lines, under their files.** At most 100 lines of a file and 1000 in all. When there may be more, Touge says so and the user narrows the search.
5. **The options are git's.** Match case, whole word, and regular expressions in git's extended syntax. A filter keeps the search to the files that the task changed, which is the question a review asks most.
6. **A click opens the file with the match selected.** Git tells where a match starts, not where it ends. The screen finds the end with the same expression in JavaScript. Where the two syntaxes differ, the cursor goes to the start and nothing is selected.
7. **A shortcut with Shift is another shortcut.** ⌘⇧F searches the task's files, and ⌘F stays the editor's search in the open file. Before this, the registry of ADR 0009 ignored Shift when ⌘ or Ctrl was held.
8. **Files can be created, renamed and deleted from the file tree.** The rule of ADR 0010 holds: nothing outside the worktree, nothing in `.git`. No operation replaces a file that is already there.
9. **Deleting asks first and does not use the system's trash.** The file is in a git worktree, and what was committed can be brought back with git. The dialog says that what was not committed is lost.
10. **These work while the agent works.** The worktree is the user's as much as the agent's, as with saving a file. The review reads the changes again after each operation.

## Consequences

- There is no replace across files. Changing many files at once is the agent's job.
- Text in files that git ignores is not found, and neither is text in binary files.
- Only the first match of a line is highlighted, and a very long line is cut.
- An expression that git accepts and JavaScript does not, such as `[[:space:]]`, finds its lines but selects nothing in the editor.
- Folders cannot be created, renamed or deleted on their own. A folder appears with the first file in it and goes away with the last.
- A file that the user deletes or renames while the agent is using it can make the agent's next step fail. Touge does not stop that.
- With search, a file tree that can be changed, an editor and a terminal, Touge is close to an editor. Anything further in that direction should first be weighed against the principle that the editor is secondary.
