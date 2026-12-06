# Releasing

How a version of Touge gets from `main` to the releases page. ADR 0022 has the reasons.

## What runs by itself

- **`check`** (`.github/workflows/check.yml`) runs on every pull request and on `main`, on macOS, Linux and Windows: the frontend build and tests, `cargo fmt --check`, `cargo clippy` and `cargo test`. It also fails when the versions disagree or when the changelog says nothing about the current one.
- **`release`** (`.github/workflows/release.yml`) runs when a tag that starts with `v` is pushed. It builds the installers and attaches them to a **draft** release, whose text is the version's part of `CHANGELOG.md` (ADR 0027). It never publishes one.

## Steps

1. Choose the version, and write it in the three places that have it: `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`. Run `cargo check` in `src-tauri` so that `Cargo.lock` follows.
2. In `CHANGELOG.md`, give the version a heading with its date, `## 0.1.0 (2026-01-31)`, and say what changed under it. What is under `## Unreleased` moves there. This text becomes the release's.
3. Check that they agree:

   ```sh
   node scripts/check-version.mjs
   node scripts/release-notes.mjs
   ```

   The second prints the text that the release will have.

4. Merge this into `main`, and wait for `check` to pass there.
5. Tag that commit and push the tag:

   ```sh
   git tag v0.1.0
   git push origin v0.1.0
   ```

6. Wait for `release`. It stops at once if the tag is not the version of step 1, or if the changelog says nothing about it.
7. Open the draft on the [releases page](https://github.com/guilhermeub/touge/releases). Check that it has the files below, install at least one of them, and read its text.
8. Publish the draft. Leave "pre-release" marked until 1.0.

## What a release has

| System | Files |
|---|---|
| macOS, Apple Silicon | `.dmg`, `.app.tar.gz` |
| macOS, Intel | `.dmg`, `.app.tar.gz` |
| Windows, x64 | `-setup.exe` (NSIS), `.msi` |
| Linux, x64 | `.AppImage`, `.deb`, `.rpm` |

## When something goes wrong

- **A build fails:** fix it on `main`, delete the tag and the draft, and tag again. A tag whose release was published is never moved: make a new version.

  ```sh
  git push origin :refs/tags/v0.1.0
  git tag -d v0.1.0
  ```

- **"Resource not accessible by integration":** the workflow could not create the release. In the repository's settings, under Actions, General, Workflow permissions, allow read and write.

## What there is not

- **Signing and notarization.** The macOS builds are signed ad hoc and the Windows ones are not signed, so both systems warn on the first run. The README tells users what to do.
- **Updates from inside the app.** Touge tells the user that a newer version was published (ADR 0026), and only of published releases, not drafts. It does not install it: a user updates by installing the new version.
