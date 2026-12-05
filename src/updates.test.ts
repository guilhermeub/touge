import assert from "node:assert/strict";
import { test } from "node:test";
import { after, newest, numbers, type Release } from "./updates.ts";

const release = (tag_name: string, more: Partial<Release> = {}): Release => ({
  tag_name,
  body: `Notes of ${tag_name}`,
  html_url: `https://github.com/guilhermeub/touge/releases/tag/${tag_name}`,
  draft: false,
  ...more,
});

test("reads the numbers of a version", () => {
  assert.deepEqual(numbers("v0.3.0"), [0, 3, 0]);
  assert.deepEqual(numbers("1.20.3"), [1, 20, 3]);
  assert.equal(numbers("nightly"), undefined);
  assert.equal(numbers("v1.0.0-beta.1"), undefined);
});

test("compares versions by number, not by text", () => {
  assert.ok(after([0, 10, 0], [0, 9, 9]));
  assert.ok(after([1, 0, 0], [0, 99, 99]));
  assert.ok(!after([0, 3, 0], [0, 3, 0]));
  assert.ok(!after([0, 2, 9], [0, 3, 0]));
});

test("finds the newest release after this version, in any order", () => {
  const found = newest([release("v0.3.0"), release("v0.10.0"), release("v0.4.0")], "0.3.0");
  assert.deepEqual(found, {
    version: "0.10.0",
    notes: "Notes of v0.10.0",
    address: "https://github.com/guilhermeub/touge/releases/tag/v0.10.0",
  });
});

test("finds nothing when this version is the newest", () => {
  assert.equal(newest([release("v0.3.0"), release("v0.2.0")], "0.3.0"), undefined);
  assert.equal(newest([], "0.3.0"), undefined);
});

test("skips drafts and tags that are not versions", () => {
  const found = newest([release("v9.0.0", { draft: true }), release("latest"), release("v0.4.0", { body: null })], "0.3.0");
  assert.equal(found?.version, "0.4.0");
  assert.equal(found?.notes, "");
});
