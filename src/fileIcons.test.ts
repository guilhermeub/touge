import assert from "node:assert/strict";
import { test } from "node:test";
import { iconOf } from "./fileIcons.ts";

test("names a language by its letters", () => {
  assert.deepEqual(iconOf("src/App.tsx"), { family: "code", letters: "TS" });
  assert.deepEqual(iconOf("Program.cs"), { family: "code", letters: "C#" });
  assert.deepEqual(iconOf("src-tauri/src/lib.rs"), { family: "code", letters: "RS" });
});

test("draws data, text and scripts", () => {
  assert.deepEqual(iconOf("appsettings.Development.json"), { family: "data", glyph: "braces" });
  assert.deepEqual(iconOf("docs/adr/0001.md"), { family: "text", glyph: "text" });
  assert.deepEqual(iconOf("scripts/build.sh"), { family: "code", glyph: "terminal" });
  assert.deepEqual(iconOf("db/001_refunds.sql"), { family: "data", glyph: "database" });
});

test("does not mind the case of a name", () => {
  assert.deepEqual(iconOf("README.MD"), iconOf("readme.md"));
  assert.deepEqual(iconOf("Dockerfile"), { family: "other", glyph: "settings" });
});

test("knows a whole name before its extension", () => {
  assert.deepEqual(iconOf("package-lock.json"), { family: "other", glyph: "lock" });
  assert.deepEqual(iconOf("web/pnpm-lock.yaml"), { family: "other", glyph: "lock" });
  assert.deepEqual(iconOf("package.json"), { family: "data", glyph: "braces" });
});

test("reads env files, whose name starts with the dot", () => {
  assert.deepEqual(iconOf(".env"), { family: "data", glyph: "braces" });
  assert.deepEqual(iconOf("app/.env.local"), { family: "data", glyph: "braces" });
});

test("gives the plain icon to what it does not know", () => {
  const plain = { family: "other", glyph: "file" };
  assert.deepEqual(iconOf("notes"), plain);
  assert.deepEqual(iconOf("data.xyz"), plain);
  assert.deepEqual(iconOf(".hidden"), plain);
  assert.deepEqual(iconOf("folder.ts/readme"), plain);
});
