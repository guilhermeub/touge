# ADR 0001: Review-first, ACP for agents, Tauri for the shell

- **Status:** accepted
- **Date:** 2026-12-03

## Context

Several open source tools already run coding agents in parallel, each in its own git worktree. Orchestration is no longer a differentiator. Reviewing agent output is the bottleneck, and the agent's reasoning is usually lost by the time a human reads the diff.

## Decision

1. **Review is the product.** Orchestration (tasks, worktrees, multiple agents) is kept as simple as possible. Effort goes into the review experience.
2. **Agents connect only through the Agent Client Protocol (ACP).** No wrapping of agent CLIs in a raw terminal. ACP gives structured plans, tool calls and diffs, which is the raw material for review.
3. **Tauri (Rust + webview) with React and TypeScript.** No Electron and no extension host, to keep the app light.
4. **Local-first data model.** A local SQLite database records tasks, agent steps, changes and evidence. No account and no cloud.
5. **MIT license, English repository.**

## Consequences

- Any ACP-compatible agent works without a custom integration; agents without ACP support are out of scope.
- The data model must link every change to the agent step that produced it from day one.
- Features that only make sense for a hosted product (auth, billing, sync) are out of scope.
