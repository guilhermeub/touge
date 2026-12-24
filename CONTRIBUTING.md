# Contributing

Touge is pre-alpha and its design still moves. For anything larger than a fix, open an issue first.

## Setup

You need [Rust](https://rustup.rs), Node.js 22 or newer, [pnpm](https://pnpm.io), git and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```sh
pnpm install
pnpm tauri dev
```

A development build keeps its own data, so it can run next to an installed Touge.

## Checks

`check` runs these on macOS, Linux and Windows for every pull request. Run them before you open one:

```sh
pnpm lint
pnpm build        # also checks the types
pnpm test

cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

`pnpm build` comes before the Rust checks, because the Rust build embeds `dist`.

## Conventions

- **Decisions.** A change to how Touge works or is built has a record in [`docs/adr`](docs/adr): context, decision, consequences. Copy the shape of the last one.
- **Changelog.** What a user would notice goes under `## Unreleased` in [`CHANGELOG.md`](CHANGELOG.md). A release takes its text from there.
- **Interface.** Every string is in both files of [`src/locales`](src/locales), and the build fails when one misses a key. [`docs/design`](docs/design) has the sizes, the colors and the rules for using them.
- **Logic apart from components.** What can be tested without React goes in a module of its own with a test next to it, like [`src/lines.ts`](src/lines.ts).
- **Tests use the real thing.** The Rust tests run git in temporary folders instead of imitating it.
- **Disabled lint rules** say why on the same line.
