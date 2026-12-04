# ADR 0024: The first run

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Touge can be installed (ADR 0022), so its first screen is now seen by people who did not build it. That screen was a tagline and a button. Nothing said what a task is, that an agent needs a login, or that a repository can have commands. A missing login was found by the first task, which failed.

Touge remembered every repository it opened, with its tasks, but only reopened the last one. Going back to another meant finding its folder again.

## Decision

1. **The screen with no repository explains and lists.** Three lines say what happens to a task, and one says that nothing leaves the computer. Under the button, the repositories that were opened before, the last one first, with how many of their tasks wait for the user.
2. **Touge still reopens the last repository when it starts.** The screen with no repository is seen on the first launch and after "Close repository", a command of the palette. The palette also opens each recent repository.
3. **A repository leaves the list, not the database.** Its row stays, marked as forgotten, because its tasks point at it. Opening it again brings it back with them.
4. **A repository whose folder is gone stays in the list**, said to be missing and not opened, until the user takes it out. It may be on a disk that is not connected.
5. **First steps, where the tasks will be.** A repository with no task shows three: connect the agent, set the commands, start a task. Each shows its state and opens the dialog that already exists. They are gone when the repository has a task, and nothing records that they were seen.
6. **The agent is asked before the task.** The new task screen starts the chosen agent once in each launch to learn whether it is connected, and offers its login there. A task can still be started with an agent that is not ready.
7. **One state for the agents in the window.** The agents dialog, the first steps and the new task show the same answers.
8. **No tour, no tips that appear with time, and nothing to dismiss.** What is shown depends only on what the repository has.
9. **No new dependency and no new table.**

## Consequences

- A new user reads what Touge is before choosing a folder, and learns of a missing login before a task fails.
- Showing the new task screen now starts an agent process, which the first time downloads it with npx. It is ended as soon as it answers. This costs a few seconds in each launch that shows that screen, and nothing from the user's subscription: no prompt is sent.
- The count of tasks that wait in a recent repository is read from the database. A task whose agent was running when Touge closed is counted as it was saved.
- Closing a repository does not stop its agents. They go on until Touge quits, as when another repository is opened.
- The first steps cannot be brought back for a repository that has tasks, and a user who deletes every task sees them again.
