# ADR 0022: Distributing Touge

- **Status:** accepted. Point 6 was replaced by [ADR 0026](0026-looking-for-a-newer-version.md).
- **Date:** 2026-12-04

## Context

Touge could only be run from source, which asks for Rust, Node.js and the Tauri prerequisites. Nothing checked a change before it reached `main` except what its author ran, and all of that was on macOS: the code has paths, processes and a terminal that behave differently on Windows and Linux.

Touge has no account, no telemetry and no hosted service (ADR 0001), and there is no Apple or Microsoft certificate to sign it with.

## Decision

1. **GitHub Actions checks every pull request and `main`**, on macOS, Linux and Windows: the frontend build and tests, `cargo fmt --check`, `cargo clippy` with warnings as errors, and `cargo test`.
2. **A tag makes a release.** Pushing `v` and a version builds the installers with Tauri's own action: `.dmg` for Apple Silicon and for Intel, NSIS and MSI for Windows, AppImage, `.deb` and `.rpm` for Linux, all x64 outside the Mac.
3. **CI never publishes.** The installers go to a draft release, marked as a pre-release, that a person reads and publishes. The workflow can write to the repository only in that job.
4. **One version.** `package.json`, `Cargo.toml` and `tauri.conf.json` each have it, so a script fails when they disagree, in every check, and when a tag is not that version, before anything is built.
5. **No signing or notarization for now.** The macOS builds are signed ad hoc, which Apple Silicon needs to run an app at all, and the Windows ones are not signed. Both systems warn on the first run, and the README says what to do. A certificate costs money each year and is the user's to buy; when there is one, it goes into the release workflow as secrets and nothing else changes.
6. **No update from inside the app.** Looking for a new version is a network request that Touge would make by itself, to a server that learns who runs it and when. The status bar shows the version, and the dialog it opens says where new ones are. The address is text to copy: Touge opens no web pages.
7. **GitHub Releases is the only channel.** No Homebrew, winget or Flatpak, and no site.
8. **Actions are named by their major version**, from their own authors: `actions/checkout`, `actions/setup-node`, `pnpm/action-setup`, `dtolnay/rust-toolchain`, `swatinem/rust-cache` and `tauri-apps/tauri-action`. No dependency is added to the app.

## Consequences

- A change that breaks Windows or Linux is seen in its pull request. Those two systems are still only built and tested by machines: nobody has used Touge there.
- A user has to trust an unsigned app, and on macOS that takes a visit to the system's settings. Some will not install it for that reason.
- A user learns of a new version only by looking. Security fixes reach people slowly.
- A release takes a tag and a click, and the click is where a person can stop a bad build.
- A major version tag of an action can move to new code. Pinning each action to a commit would close that, at the cost of updating the pins by hand.
- Linux on ARM and Windows on ARM have no build.
