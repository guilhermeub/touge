# ADR 0002: Interface internationalization from the start

- **Status:** accepted
- **Date:** 2026-12-03

## Context

Touge is built in English but used by people who work in other languages. Adding translations to an existing interface means finding every string again. Most of the text on screen, however, is not ours: it comes from the agent, from git or from the code under review.

## Decision

1. **The interface uses react-i18next.** Every UI string lives in `src/locales`, one JSON file per language. We start with `en` and `pt-BR`.
2. **The operating system's language is the default.** A switcher in the top bar overrides it, and the choice is stored on the machine. Any other system language falls back to English.
3. **Agent output and code are never translated.** This includes messages, tool call titles, permission options, commands, paths, diffs and git errors.
4. **The Rust backend sends error codes, not sentences.** The frontend translates the code and shows any detail from git or the agent as it is.
5. **Locale files ship with the app.** Nothing is loaded from the network.

## Consequences

- A new UI string needs an entry in every locale file. The build fails if a locale misses a key.
- State keeps codes instead of translated text, so a language change applies to what is already on screen.
- Permission buttons can appear in a different language from the rest of the interface, because the agent writes them.
- A new language is a new JSON file plus an entry in `src/i18n.ts`.
- The repository stays in English, as decided in [ADR 0001](0001-review-first-acp-tauri.md).
