import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tool } from "./backend.ts";
import { contextOf } from "./context.ts";
import type { Item } from "./conversation.ts";

const root = "/work/shop";
const user = (text: string): Item => ({ kind: "user", text });
const tool = (id: string, kind: Tool["kind"], ...files: string[]): Item => ({
  kind: "tool",
  tool: { id, kind, title: id, paths: files.map((file) => `${root}/${file}`) },
});
const hunk = (file: string, step: string | null, isNew = false) => ({
  id: `${file}-${step}`,
  file,
  from: null,
  step,
  lines: [{ old: isNew ? null : 1, new: 1, text: "" }],
});
const change = (...hunks: ReturnType<typeof hunk>[]) => ({ id: "c", hunks });

test("tells what the agent read, searched and ran in the turn that made a change", () => {
  const items = [
    user("add refunds"),
    tool("r1", "read", "src/charge.ts"),
    tool("r2", "read", "src/refund.ts"),
    tool("s1", "search"),
    tool("x1", "execute"),
    tool("e1", "edit", "src/refund.ts"),
    user("now the docs"),
    tool("r3", "read", "README.md"),
    tool("e2", "edit", "docs/api.md"),
  ];
  const context = contextOf(items, change(hunk("src/refund.ts", "e1")), root);
  assert.equal(context.recorded, true);
  assert.deepEqual(context.requests, ["add refunds"]);
  assert.deepEqual(context.read, ["src/charge.ts"]);
  assert.deepEqual(context.searches.map(({ tool }) => tool.id), ["s1"]);
  assert.deepEqual(context.commands.map(({ tool }) => tool.id), ["x1"]);
  assert.deepEqual(context.unread, []);
});

test("names the files that were changed with no step that read them", () => {
  const items = [
    user("first"),
    tool("r1", "read", "a.ts"),
    user("second"),
    tool("e1", "edit", "a.ts"),
    tool("e2", "edit", "b.ts"),
    tool("e3", "edit", "new.ts"),
    tool("r2", "read", "b.ts"),
  ];
  const all = change(hunk("a.ts", "e1"), hunk("b.ts", "e2"), hunk("new.ts", "e3", true));
  // `a.ts` was read in an earlier turn, `new.ts` did not exist, and `b.ts` was read only afterwards.
  assert.deepEqual(contextOf(items, all, root).unread, ["b.ts"]);
});

test("says nothing of a change that no step made, or of steps that do not say what they do", () => {
  const items = [user("go"), tool("t1", undefined, "a.ts")];
  const edits = contextOf(items, change(hunk("a.ts", null)), root);
  assert.deepEqual([edits.recorded, edits.requests, edits.unread], [false, [], ["a.ts"]]);
  assert.equal(contextOf(items, change(hunk("a.ts", "t1")), root).recorded, false);
});
