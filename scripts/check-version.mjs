// Fails unless package.json, Cargo.toml and tauri.conf.json have the same
// version. With a tag as its argument, such as v0.1.0, the tag must have it too.
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const versions = {
  "package.json": JSON.parse(read("package.json")).version,
  "src-tauri/tauri.conf.json": JSON.parse(read("src-tauri/tauri.conf.json")).version,
  // The first `version` of the file is the package's own.
  "src-tauri/Cargo.toml": read("src-tauri/Cargo.toml").match(/^version = "(.+)"$/m)?.[1],
};
const tag = process.argv[2];
if (tag) versions[`tag ${tag}`] = tag.replace(/^v/, "");

const found = new Set(Object.values(versions));
if (found.size > 1 || found.has(undefined)) {
  console.error("The versions do not agree:");
  for (const [where, version] of Object.entries(versions)) console.error(`  ${where}: ${version}`);
  process.exit(1);
}
console.log(`Version ${[...found][0]}`);
