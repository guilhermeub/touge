# ADR 0019: Comments anywhere in a changed file

- **Status:** accepted
- **Date:** 2026-12-04

## Context

A comment belonged to a line of the diff (ADR 0004, ADR 0017). The lines that the user asks to see around a hunk could not be commented on, and neither could a file as a whole. Often what a review has to say is about what the agent did not touch: the caller that it forgot, or a file that should be two.

The review was read when the agent started or ended a turn. Files that the user changed in an editor of their own, or in the terminal, were not in it until then.

## Decision

1. **Any line of a changed file can be commented on.** The lines around a hunk, shown on request, are chosen like the lines of the diff. The comment keeps the line's number and text in the file as it is now, like a comment on an added line.
2. **A file can be commented on as a whole.** A button above the file's first lines on screen. It is kept as a comment on line 0 with no text, so nothing in the storage changes. The agent is sent the file's name with no line.
3. **Only in files that the task changed.** What is about the rest of the repository belongs in the conversation.
4. **Touge tells whether such a comment still has its line.** A comment on a line outside the diff cannot be compared with the diff. With each review, Touge checks that the last snapshot has the same text at the same line. If it has not, or the file is no longer changed by the task, the comment goes to the list of comments on lines that changed (ADR 0017). A comment on a whole file goes there only when the task no longer changes the file.
5. **Lines with comments are shown without asking.** When a hunk is on screen, the lines between it and a comment are read and shown. What is below a file's last hunk belongs to it, and the rest to the hunk after it.
6. **In a part of the timeline, only the lines that the file has now.** A part's removed lines are numbered as they were before that part, not before the task, so a comment on one could not be placed in the whole task. Parts that do not end at the present files take no comments, as before.
7. **The review is read again when the window gets the focus and when the review is opened**, unless the agent is working. If nothing changed, nothing is drawn again, and the selection, the marks and the comments stay. A reading that started before something the user did here is discarded and made again.
8. **No file watcher.** It would need a new dependency, and the two moments above are when the user looks at the review.
9. **No new dependency.**

## Consequences

- A review can point at what is missing, not only at what is there.
- A comment made on a line shown below one hunk may be shown, later, above the next one, which can be in another change.
- The check of a comment's line is exact: same number and same text. A line that only moved counts as changed, as it does for comments on added lines.
- Reading the review takes a snapshot, so coming back to the window costs one, about as long as opening the task.
- Comments on a range of lines, comments in the Files view and suggestions that can be applied are not part of this.
