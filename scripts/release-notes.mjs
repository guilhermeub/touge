// Prints the text of a release: what CHANGELOG.md says about a version, and
// where the instructions to install are. Fails when the changelog has nothing
// about that version, so that no release goes out without its notes.
//
//   node scripts/release-notes.mjs          the version in package.json
//   node scripts/release-notes.mjs v0.4.0   the version of a tag
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const INSTALL = "How to install: https://github.com/guilhermeub/touge#installing";

/**
 * What `changelog` says about `version`: the lines under its `## ` heading, up
 * to the next one. Nothing when the version has no heading or no text under it.
 */
export function notesOf(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  // A heading is the version alone or the version and its date: `## 0.4.0 (2026-12-04)`.
  const start = lines.findIndex((line) => line === `## ${version}` || line.startsWith(`## ${version} `));
  if (start === -1) return undefined;
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith("## "));
  const notes = lines.slice(start + 1, length === -1 ? undefined : start + 1 + length).join("\n").trim();
  return notes || undefined;
}

/** The whole text of the release of `version`. */
export function bodyOf(changelog, version) {
  const notes = notesOf(changelog, version);
  return notes && `${notes}\n\n${INSTALL}`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const version = (process.argv[2] ?? JSON.parse(read("package.json")).version).replace(/^v/, "");
  const body = bodyOf(read("CHANGELOG.md"), version);
  if (!body) {
    console.error(`CHANGELOG.md says nothing about version ${version}.`);
    process.exit(1);
  }
  console.log(body);
}
