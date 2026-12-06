# ADR 0027: Release notes from the changelog

- **Status:** accepted
- **Date:** 2026-12-05

## Context

Every release was made with the same text, a sentence that pointed at `CHANGELOG.md`. Pasting the version's part of the changelog was a step for a person (ADR 0022), and it was not done. Since ADR 0026, the About dialog shows a newer release's text to tell the user what changed, so that sentence is what a user reads.

## Decision

1. **The changelog is the only place where a version's changes are written.** A release's text is the part of `CHANGELOG.md` under that version's heading, followed by a line with the address of the instructions to install.
2. **A script reads it.** `scripts/release-notes.mjs` prints that text for a version or a tag. The `release` workflow runs it once, before the builds, and gives its output to every build as the release's text.
3. **No notes, no release.** The script fails when the changelog has no heading for the version or nothing under it. In `release` that stops the workflow before anything is built. `check` runs it for the current version in every pull request, so the gap is found before a tag exists.
4. **The text is not processed.** No link is rewritten and no heading is changed. The About dialog shows it as plain text, so the changelog's Markdown is read as it was written.
5. **Changes that are in no version yet go under `## Unreleased`**, which no version matches. They move under a version's heading when one is made.
6. **No new dependency**, in the app or in the workflows.

## Consequences

- A release says what changed without a manual step, and the update notice of ADR 0026 has something to show.
- The changelog is now read by users inside the app. A careless entry is seen there.
- Releases made before this keep their old text unless someone edits them.
- GitHub's own generated notes are not used: they list pull requests, and Touge's are named after milestones.
- The workflow is exercised only when a tag is pushed. Until the next version, what was checked is the script, its tests and the step in `check`.
