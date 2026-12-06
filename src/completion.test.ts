import assert from "node:assert/strict";
import test from "node:test";
import { complete, matchCommands, tokenAt } from "./completion.ts";

const commands = [
  { name: "review", description: "Review the changes" },
  { name: "compact", description: "Make the conversation shorter" },
  { name: "pr-comments", description: "Read the pull request's comments" },
];

test("a command is the message's first word", () => {
  assert.deepEqual(tokenAt("/re", 3), { kind: "command", query: "re", start: 0, end: 3 });
  assert.deepEqual(tokenAt("/", 1), { kind: "command", query: "", start: 0, end: 1 });
  // The caret is inside the word: the whole word is replaced.
  assert.deepEqual(tokenAt("/review now", 3), { kind: "command", query: "re", start: 0, end: 7 });
  assert.equal(tokenAt("/review now", 9), null);
  assert.equal(tokenAt("see /re", 7), null);
  assert.equal(tokenAt("a/b", 3), null);
});

test("commands that start with what was written come first", () => {
  const names = (query: string) => matchCommands(commands, query).map(({ name }) => name);
  assert.deepEqual(names(""), ["review", "compact", "pr-comments"]);
  assert.deepEqual(names("co"), ["compact", "pr-comments"]);
  assert.deepEqual(names("RE"), ["review"]);
  assert.deepEqual(names("x"), []);
});

test("the chosen word replaces what was written", () => {
  const text = "/re the tests";
  assert.deepEqual(complete(text, tokenAt(text, 3)!, "/review"), { text: "/review the tests", caret: 8 });
  assert.deepEqual(complete("/", tokenAt("/", 1)!, "/compact"), { text: "/compact ", caret: 9 });
});
