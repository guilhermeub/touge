import assert from "node:assert/strict";
import test from "node:test";
import type { TaskEvent } from "./backend.ts";
import { addEvents, compactedTurns } from "./conversation.ts";

test("a compaction stays where it began and takes what the agent says of it later", () => {
  const events: TaskEvent[] = [
    { type: "compaction", id: "c1", status: "inProgress" },
    { type: "text", messageId: "m1", text: "Going on." },
    { type: "compactionSummary", id: "c1", text: "Kept " },
    { type: "compactionSummary", id: "c1", text: "this." },
    { type: "compaction", id: "c1", status: "completed" },
  ];
  assert.deepEqual(addEvents([], events), [
    { kind: "compaction", id: "c1", status: "completed", summary: "Kept this.", error: undefined },
    { kind: "agent", messageId: "m1", text: "Going on." },
  ]);

  // A whole summary replaces the pieces, and one update is enough.
  const whole: TaskEvent = { type: "compaction", id: "c1", status: "completed", summary: "All of it." };
  const [first] = addEvents([], [...events, whole]);
  assert.equal(first.kind === "compaction" && first.summary, "All of it.");
  const [only] = addEvents([], [{ type: "compaction", id: "c2", status: "failed", error: "no room" }]);
  assert.deepEqual(only, { kind: "compaction", id: "c2", status: "failed", summary: "", error: "no room" });
  // A piece may come before any update.
  const [early] = addEvents([], [{ type: "compactionSummary", id: "c3", text: "Kept" }]);
  assert.deepEqual(early, { kind: "compaction", id: "c3", status: "inProgress", summary: "Kept" });
});

test("a compaction that was not finished when the agent went away is closed", () => {
  const items = addEvents([], [{ type: "compaction", id: "c1", status: "inProgress" }, { type: "interrupted" }]);
  assert.equal(items[0].kind === "compaction" && items[0].status, "cancelled");
});

test("finds the turns in which the agent made its context shorter, from the last one back", () => {
  const prompt = (text: string): TaskEvent => ({ type: "prompt", text });
  const items = addEvents([], [
    prompt("one"),
    { type: "compaction", id: "c1", status: "completed" },
    prompt("two"),
    prompt("three"),
    { type: "compaction", id: "c2", status: "failed" },
    { type: "compaction", id: "c3", status: "completed" },
  ]);
  assert.deepEqual([...compactedTurns(items)].sort(), [0, 2]);
  assert.equal(compactedTurns([]).size, 0);
});

test("a notice stays where the agent sent it, and two that say the same are two", () => {
  const notice: TaskEvent = { type: "notice", severity: "warning", title: "Usage limit is near" };
  const items = addEvents([], [{ type: "text", messageId: "m1", text: "Working." }, notice, notice, { type: "interrupted" }]);
  const kept = { kind: "notice", severity: "warning", title: "Usage limit is near", description: undefined };
  assert.deepEqual(items.slice(1, 3), [kept, kept]);
});

test("a question takes its answer, and one that nobody answered is closed with the agent", () => {
  const ask = (id: string, shown = true): TaskEvent => ({ type: "question", id, message: "Which?", fields: [], shown });
  const reply = { action: "accept", values: { db: "pg" } } as const;
  // An agent that starts again counts from one: the answer is for the newest.
  const items = addEvents([], [ask("q1"), { type: "stopped", error: { code: "agent" } }, ask("q1"), { type: "replied", id: "q1", reply }]);
  const replies = items.flatMap((item) => (item.kind === "question" ? [item.reply] : []));
  assert.deepEqual(replies, [{ action: "cancel" }, reply]);
  // One that Touge closed by itself has no answer to wait for.
  const [closed] = addEvents([], [ask("q2", false), { type: "interrupted" }]);
  assert.equal(closed.kind === "question" && closed.reply, undefined);
});
