import assert from "node:assert/strict";
import { test } from "node:test";
import type { Problem } from "./backend.ts";
import { split, whereOf } from "./problems.ts";

const problem = (file: string, line: number, column: number | null = null): Problem => {
  return { file, line, column, severity: "error", message: "no" };
};

test("puts first the problems on lines that the task added", () => {
  const lines = [
    { old: 1, new: 1, text: "kept" },
    { old: 2, new: null, text: "removed" },
    { old: null, new: 2, text: "added" },
  ];
  const hunks = [{ id: "h", file: "a.ts", from: null, step: null, lines }];
  const problems = [problem("a.ts", 1), problem("a.ts", 2), problem("b.ts", 2), problem("a.ts", 9)];

  const { mine, others } = split(problems, hunks);

  assert.deepEqual(mine.map(whereOf), ["a.ts:2"]);
  assert.deepEqual(others.map(whereOf), ["a.ts:1", "b.ts:2", "a.ts:9"]);
  assert.equal(whereOf(problem("a.ts", 3, 7)), "a.ts:3:7");
});
