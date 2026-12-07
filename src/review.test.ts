import assert from "node:assert/strict";
import test from "node:test";
import type { Hunk, TaskEvent } from "./backend.ts";
import { addEvents } from "./conversation.ts";
import { groupBySteps, plansOf, toolItems } from "./review.ts";

const step = (text: string, status: "pending" | "in_progress" | "completed") => ({ text, status });
const tool = (id: string): TaskEvent => ({ type: "tool", tool: { id, title: id, status: "completed" } });
const change = { id: "c", hunks: [{ step: "t1" } as Hunk] };

test("the agent's plans are told apart by id, and the last word on each one counts", () => {
  const events: TaskEvent[] = [
    { type: "plan", id: "a", steps: [step("Read", "in_progress"), step("Write", "pending")] },
    { type: "planText", id: "b", text: "# Plan B", path: "/w/b.md" },
    tool("t1"),
    { type: "plan", id: "a", steps: [step("Read", "completed"), step("Write", "in_progress")] },
    tool("t2"),
    { type: "planText", id: "c", text: "Gone soon" },
    { type: "planRemoved", id: "c" },
    // For a plan that is not there: nothing.
    { type: "planRemoved", id: "z" },
    { type: "plan", id: "d", steps: [] },
  ];
  const items = addEvents([], events);
  assert.deepEqual(plansOf(items, change), [
    // The step that the agent was at when it made the change, not the one it is at now.
    { id: "a", steps: [{ ...step("Read", "completed"), current: true }, { ...step("Write", "in_progress"), current: false }] },
    { id: "b", text: "# Plan B", path: "/w/b.md" },
  ]);
  const shown = items.flatMap((item) => (item.kind === "planText" || item.kind === "plan" ? [[item.id, item.fresh]] : []));
  assert.deepEqual(shown, [["a", true], ["b", true], ["a", false], ["c", true], ["d", true]]);
  assert.equal(items.filter((item) => item.kind === "planRemoved").length, 1);
});

test("an agent that names no plan has one, and a plan may change from steps to text", () => {
  const events: TaskEvent[] = [
    { type: "plan", steps: [step("One", "pending")] },
    { type: "plan", steps: [step("Two", "pending")] },
    { type: "plan", id: "a", steps: [step("Three", "pending")] },
    { type: "planText", id: "a", text: "Now as text" },
  ];
  assert.deepEqual(plansOf(addEvents([], events), change), [
    { id: undefined, steps: [{ ...step("Two", "pending"), current: false }] },
    { id: "a", text: "Now as text", path: undefined },
  ]);
});

test("a change that a subagent made has its steps, and marks the task's plan like any other", () => {
  const events: TaskEvent[] = [
    { type: "plan", id: "a", steps: [step("Write", "in_progress")] },
    { type: "subagent", session: "c1", title: "Writer", state: "running" },
    { type: "child", session: "c1", event: { type: "plan", id: "a", steps: [step("Its own", "in_progress")] } },
    { type: "child", session: "c1", event: tool("t1") },
    tool("t2"),
  ];
  const items = addEvents([], events);
  assert.deepEqual(toolItems(items).map(({ tool, by }) => [tool.id, by]), [["t1", "Writer"], ["t2", undefined]]);
  // The subagent's own plan is not the task's.
  assert.deepEqual(plansOf(items, change), [{ id: "a", steps: [{ ...step("Write", "in_progress"), current: true }] }]);
  const [group] = groupBySteps([{ id: "h", step: "t1" } as Hunk], items);
  assert.equal(group.title, "t1");
});
