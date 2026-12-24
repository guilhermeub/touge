# Security

Touge starts programs, runs an agent on your code and shows the page of an app that the agent wrote. This is what it protects against, and what it does not.

## What Touge does

- **The interface has no direct access to the system.** Apart from asking GitHub whether there is a newer version, it can only call Touge's own commands, and its content security policy loads scripts from the app alone.
- **The file editor stays in the task's worktree.** A path that leaves it, also through a symbolic link, is refused, and so is git's own folder.
- **Commands come from you.** The setup, run, test and check commands are kept on your computer and never read from a repository.
- **The app preview is a sandboxed frame** that loads only local addresses and gets none of Touge's commands ([ADR 0025](docs/adr/0025-app-preview.md)).
- **A page that an agent asks you to visit** opens in your browser, over HTTPS or on this computer, and only after you see its address and agree ([ADR 0038](docs/adr/0038-questions-by-link.md)).
- **An approval is for what you reviewed.** If the files changed since, the merge is refused.

## What Touge does not do

- **It does not sandbox agents.** An agent runs with your user's permissions. A worktree keeps its work apart from yours, but it is not a barrier. What an agent asks before doing is up to the agent and its settings.
- **It does not sandbox the commands** of a repository, or the code that an agent wrote when you run or test it.
- **The builds are not signed** ([ADR 0022](docs/adr/0022-distributing-touge.md)).

## Reporting a problem

Open an [issue](https://github.com/guilhermeub/touge/issues) that says you found a security problem, without the details, and you will get a private way to send them. Only the latest version gets fixes.
