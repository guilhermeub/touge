import assert from "node:assert/strict";
import test from "node:test";
import type { TaskEvent } from "./backend.ts";
import { addEvents, compactedTurns, type Item, subagentTitles, waits, withSubagentTools } from "./conversation.ts";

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

test("a question with a page tells that the user went there, and then that it is done", () => {
  const link = "https://agent.example.com/connect";
  const ask: TaskEvent = { type: "question", id: "q1", message: "Authorize.", fields: [], link, shown: true };
  const asked = (items: Item[]) => {
    const item = items.at(-1);
    return item?.kind === "question" ? item : assert.fail();
  };
  const waiting = addEvents([], [ask]);
  assert.deepEqual([asked(waiting).link, waits(waiting)], [link, true]);
  const opened = addEvents(waiting, [{ type: "replied", id: "q1", reply: { action: "open" } }]);
  assert.deepEqual([asked(opened).finished, waits(opened)], [undefined, false]);
  // Said for a question that nobody asked, it changes nothing.
  const done = addEvents(opened, [{ type: "finished", id: "q9" }, { type: "finished", id: "q1" }]);
  assert.deepEqual([asked(done).reply, asked(done).finished], [{ action: "open" }, true]);
});

const child = (session: string, event: TaskEvent): TaskEvent => ({ type: "child", session, event });

test("what a subagent does stays in its block, however deep, where the agent first spoke of it", () => {
  const events: TaskEvent[] = [
    { type: "text", messageId: "m1", text: "Handing it over." },
    { type: "subagent", session: "c1", title: "Tests", description: "Runs them", state: "running" },
    { type: "text", messageId: "m2", text: "Meanwhile." },
    child("c1", { type: "text", messageId: "a", text: "On " }),
    child("c1", { type: "text", messageId: "a", text: "it." }),
    // Its own subagent is told in its session, and so is inside it.
    child("c1", { type: "subagent", session: "c2", state: "running" }),
    child("c2", { type: "tool", tool: { id: "t1", title: "cargo test", status: "completed" } }),
    // Absent leaves the title, and null takes the description away.
    { type: "subagent", session: "c1", description: null, state: "done" },
    { type: "message", id: "x", from: "c1", to: "main", text: "All " },
    { type: "messagePiece", id: "x", text: "green." },
  ];
  const items = addEvents([], events);
  assert.deepEqual(items, [
    { kind: "agent", messageId: "m1", text: "Handing it over." },
    {
      kind: "subagent",
      session: "c1",
      title: "Tests",
      description: undefined,
      state: "done",
      items: [
        { kind: "agent", messageId: "a", text: "On it." },
        {
          kind: "subagent",
          session: "c2",
          title: undefined,
          description: undefined,
          state: "running",
          items: [{ kind: "tool", tool: { id: "t1", title: "cargo test", status: "completed" }, options: undefined }],
        },
      ],
    },
    { kind: "agent", messageId: "m2", text: "Meanwhile." },
    { kind: "message", id: "x", from: "c1", to: "main", text: "All green." },
  ]);
  assert.deepEqual([...subagentTitles(items)], [["c1", "Tests"], ["c2", undefined]]);
  // Where every session's calls are told together, each says who made it.
  const [call] = withSubagentTools(items).filter((item) => item.kind === "tool");
  assert.equal(call.kind === "tool" && call.by, "");

  // A session that the agent never spoke of is shown by itself.
  const [lost] = addEvents([], [child("c9", { type: "text", messageId: null, text: "Hello" })]);
  assert.equal(lost.kind === "subagent" && lost.session === "c9" && lost.state === "unknown" && lost.items.length, 1);
});

test("stopping the turn leaves what a subagent waits for until the subagent stops", () => {
  const tool = { id: "t1", title: "rm -rf build" };
  const asks: TaskEvent[] = [
    { type: "tool", tool: { id: "t0", title: "ls", status: "in_progress" } },
    { type: "subagent", session: "c1", state: "requiresAction" },
    child("c1", { type: "permission", id: "t1", tool, options: [{ id: "yes", name: "Allow", kind: "allow_once" }] }),
    child("c1", { type: "question", id: "q1", message: "Sure?", fields: [], shown: true }),
  ];
  const inside = (items: Item[]) => {
    const block = items.find((item) => item.kind === "subagent");
    return block?.kind === "subagent" ? block : assert.fail();
  };
  const waiting = addEvents([], asks);
  assert.equal(waits(waiting), true);

  const stopped = addEvents(waiting, [{ type: "cancelled" }]);
  assert.equal(stopped[0].kind === "tool" && stopped[0].tool.status, "cancelled");
  assert.equal(waits(stopped), true);

  // An answer finds the request in the subagent's session.
  const answered = addEvents(stopped, [child("c1", { type: "answered", id: "t1" })]);
  assert.equal(waits(answered), true);
  const replied = addEvents(answered, [child("c1", { type: "replied", id: "q1", reply: { action: "decline" } })]);
  assert.equal(waits(replied), false);

  const closed = addEvents(stopped, [{ type: "subagent", session: "c1", state: "halted" }, child("c1", { type: "cancelled" })]);
  assert.equal(waits(closed), false);
  assert.deepEqual(inside(closed).items[0], { kind: "tool", tool: { ...tool, status: "cancelled" } });

  // An agent that is gone takes its subagents with it: nobody knows what they were doing.
  const gone = addEvents(waiting, [{ type: "interrupted" }]);
  assert.equal(waits(gone), false);
  assert.equal(inside(gone).state, "unknown");
});
