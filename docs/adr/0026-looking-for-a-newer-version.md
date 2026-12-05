# ADR 0026: Looking for a newer version

- **Status:** accepted
- **Date:** 2026-12-04

## Context

ADR 0022 decided that Touge would not look for updates: the request is one that Touge makes by itself, to a server that learns who runs it and when. Its cost was written there too: a user learns of a new version only by looking, and fixes reach people slowly. Four versions later that cost is real. Someone who installed 0.1.0 has no way to know that it was the first of several.

This ADR replaces point 6 of ADR 0022. The rest of it stands.

## Decision

1. **Touge asks, and only tells.** It asks GitHub for the public releases of its own repository and compares them with the version that runs. It downloads and installs nothing. Installing by itself would need Tauri's updater plugin, a signing key kept as a secret, and a different release; that can be another decision.
2. **The request is made by the window**, with `fetch`, to `https://api.github.com`, which the content security policy now names in `connect-src`. No dependency is added, and the Rust side makes no request.
3. **The request says nothing.** No account, no token, no cookie, no referrer and no identifier of the user, the computer or the copy of Touge. The same address is asked by every copy. GitHub sees the address of the connection and the webview's own user agent, as with any page.
4. **At most once a day, when Touge starts**, and whenever the user asks with "Look now". When it was last asked and what was found are kept in the webview's storage (ADR 0008).
5. **On by default, with the switch next to the explanation.** The About dialog says what is asked and has the checkbox that turns it off. Turned off, Touge makes no request by itself.
6. **Pre-releases count, drafts never do.** Every release is a pre-release while Touge is pre-alpha, and GitHub does not show drafts to a request with no account. GitHub does not document the order of the list, so Touge compares the versions itself.
7. **A newer version is a mark, not an interruption.** The version in the status bar takes the attention color, and the About dialog shows the version, the text of its release and the address of its page, to be copied. Nothing opens by itself and no notification is sent.
8. **A failure by itself is silent.** With no network, or when GitHub refuses, nothing changes on screen and Touge tries again the next time it starts. Only "Look now" says that it failed.

## Consequences

- A user learns of a new version within a day of opening Touge, without looking for it.
- "No telemetry" still holds, and "sends nothing anywhere" no longer does: the About dialog and the README now say exactly what is asked and how to turn it off.
- A release has to be published to be found. A draft that is never published is never announced.
- GitHub allows 60 requests an hour for each address with no account. Touge makes one a day; many people behind one address could still be refused, and then they are not told of a version until a later day.
- The text shown is the release's own, which today only points at the changelog. It is shown as plain text, never as markup.
- The window can now reach `api.github.com`. Nothing else was opened in the content security policy.
- A version that is only a tag with a suffix, such as `v1.0.0-beta.1`, is not announced.
