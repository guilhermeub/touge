import assert from "node:assert/strict";
import test from "node:test";
import { complete, matchCommands, matchFiles, mentioned, tokenAt } from "./completion.ts";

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

const files = ["README.md", "docs/read me.md", "src/app.ts", "src/app.test.ts", "src/happy/index.ts", "src/main.ts"];

test("a file is a word that starts with an at sign", () => {
  assert.deepEqual(tokenAt("see @src/a", 10), { kind: "file", query: "src/a", start: 4, end: 10 });
  assert.deepEqual(tokenAt("@", 1), { kind: "file", query: "", start: 0, end: 1 });
  assert.deepEqual(tokenAt("fix @ap now", 7), { kind: "file", query: "ap", start: 4, end: 7 });
  // An address is not a file.
  assert.equal(tokenAt("me@example", 10), null);
  const text = "fix @ap now";
  assert.deepEqual(complete(text, tokenAt(text, 7)!, "@src/app.ts"), { text: "fix @src/app.ts now", caret: 16 });
});

test("files are found by name before they are found by folder", () => {
  assert.deepEqual(matchFiles(files, "app"), ["src/app.ts", "src/app.test.ts", "src/happy/index.ts"]);
  assert.deepEqual(matchFiles(files, "READ"), ["README.md", "docs/read me.md"]);
  assert.deepEqual(matchFiles(files, "src/m"), ["src/main.ts"]);
  assert.deepEqual(matchFiles(files, "", 2), ["README.md", "docs/read me.md"]);
});

test("a message points to the files that it names", () => {
  assert.deepEqual(mentioned("compare @src/app.ts with @src/main.ts.", files), ["src/app.ts", "src/main.ts"]);
  // The longest path wins, and a path may have a space.
  assert.deepEqual(mentioned("@src/app.test.ts and @docs/read me.md, twice @src/app.test.ts", files), [
    "src/app.test.ts",
    "docs/read me.md",
  ]);
  assert.deepEqual(mentioned("mail me@README.md or see @src/app.tsx and @nothing", files), []);
});
