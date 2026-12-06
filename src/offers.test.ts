import assert from "node:assert/strict";
import test from "node:test";
import type { TaskEvent } from "./backend.ts";
import { addOffers, grouped, NOTHING } from "./offers.ts";

const commands = [{ name: "review", description: "Review the changes" }];
const modes = [
  { id: "ask", name: "Ask" },
  { id: "plan", name: "Plan" },
];

const settings = [{ id: "model", name: "Model", current: "m1", values: [{ id: "m1", name: "Model 1" }] }];

test("keeps the last commands and modes that the agent said", () => {
  const events: TaskEvent[] = [
    { type: "ready", agent: "Agent", forgot: false },
    { type: "modes", modes, current: "ask" },
    { type: "commands", commands },
    { type: "modes", modes, current: "plan" },
    { type: "accepts", images: true },
    { type: "settings", settings: [] },
    { type: "settings", settings },
  ];
  const expected = { commands, modes, current: "plan", live: true, settings, images: true };
  assert.deepEqual(addOffers(NOTHING, events), expected);
});

test("an agent that stopped offers nothing", () => {
  const offers = addOffers(NOTHING, [
    { type: "commands", commands },
    { type: "modes", modes, current: "ask" },
  ]);
  assert.equal(addOffers(offers, [{ type: "interrupted" }]), NOTHING);
  // No modes at all is not a session whose mode can be changed.
  assert.equal(addOffers(NOTHING, [{ type: "modes", modes: [], current: "" }]).live, false);
});

test("lists a setting's values under the groups that the agent gave them", () => {
  const [a, b, c, d] = [
    { id: "a", name: "A", group: "Fast" },
    { id: "b", name: "B", group: "Fast" },
    { id: "c", name: "C", group: "Deep" },
    { id: "d", name: "D" },
  ];
  assert.deepEqual(grouped([a, b, c, d]), [
    { name: "Fast", values: [a, b] },
    { name: "Deep", values: [c] },
    { name: undefined, values: [d] },
  ]);
  assert.deepEqual(grouped([]), []);
});
