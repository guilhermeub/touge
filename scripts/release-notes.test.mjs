import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyOf, notesOf } from "./release-notes.mjs";

const changelog = `# Changelog

Intro.

## Unreleased

### Changed

- Something that is in no version yet.

## 0.10.0 (not released yet)

## 0.4.0 (2026-12-04)

Knowing that there is a newer version.

### Added

- A mark on the version.

## 0.4 (2026-01-01)

Not a version of three numbers.

## 0.3.0

Last one.
`;

test("takes the lines of a version, without its heading", () => {
  assert.equal(notesOf(changelog, "0.4.0"), "Knowing that there is a newer version.\n\n### Added\n\n- A mark on the version.");
});

test("takes the last version up to the end of the file", () => {
  assert.equal(notesOf(changelog, "0.3.0"), "Last one.");
});

test("does not take a version whose name only starts the same", () => {
  assert.equal(notesOf(changelog, "0.4"), "Not a version of three numbers.");
  assert.equal(notesOf(changelog, "0.1"), undefined);
});

test("finds nothing for a version with no heading or no text", () => {
  assert.equal(notesOf(changelog, "9.9.9"), undefined);
  assert.equal(notesOf(changelog, "0.10.0"), undefined);
  assert.equal(bodyOf(changelog, "0.10.0"), undefined);
});

test("reads a changelog with Windows line endings", () => {
  assert.equal(notesOf(changelog.replaceAll("\n", "\r\n"), "0.3.0"), "Last one.");
});

test("ends the release's text with where to install", () => {
  assert.match(bodyOf(changelog, "0.3.0"), /^Last one\.\n\nHow to install: https:\/\/github\.com\/guilhermeub\/touge#installing$/);
});
