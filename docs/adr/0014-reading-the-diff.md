# ADR 0014: Reading the diff

- **Status:** accepted
- **Date:** 2026-12-04

## Context

The review is where the user decides, and the diff is what they read to decide. Until now it was one column of whole lines with three lines around each change. A line with one word changed looked like a line removed and another added, and seeing a little more of the file meant leaving the review for the editor. The design shows a switch between a unified and a split diff.

## Decision

1. **The diff has two layouts.** Unified, as before, and side by side, with the lines from before the task on the left. The choice is layout state, kept in the webview (ADR 0008).
2. **A narrow diff stays unified.** Under 560px two columns of code are too short to read, so the choice waits until there is room.
3. **Side by side, long lines wrap.** Scrolling one column sideways would hide the other.
4. **A removed line sits next to the added line that it changed into.** Lines are paired when they have enough words in common, in order. The lines between such pairs sit next to each other in order.
5. **What changed inside a paired line is marked.** The words that differ get a stronger shade of the line's own color. Lines with less than 40% in common are shown as two lines, with nothing marked.
6. **The screen computes the pairing and the marks.** They come from the hunk's lines alone, and are a way of showing them. The backend still sends plain lines (ADR 0004), and hunk ids do not change.
7. **More of the file can be shown around a hunk, twenty lines at a time.** The backend reads them from the snapshot under review, never from the working files, so they match the diff even while the agent works. It only reads snapshots of that task.
8. **Lines shown around a hunk cannot be commented on.** A comment is about a change. The agent receives it with the line of the diff that it is on.
9. **No new color and no dependency.** The marks are the green and red of the diff. The comparison of words is a small module with tests, run by Node's own test runner.

## Consequences

- The pairing is a heuristic. A line that was rewritten is shown as removed and added, even when the user would call it changed.
- Very long lines, over 200 words, are not compared word by word.
- Lines around a hunk are only read for the file as it is after the task. A deleted file has none.
- Two hunks of the same file that are both on screen can each show the lines between them.
- The frontend now has tests of its own. They cover logic that does not need a browser, not components.
