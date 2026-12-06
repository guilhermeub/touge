import assert from "node:assert/strict";
import test from "node:test";
import type { TaskEvent } from "./backend.ts";
import { addOffers, NOTHING } from "./offers.ts";

const commands = [{ name: "review", description: "Review the changes" }];
const modes = [
  { id: "ask", name: "Ask" },
  { id: "plan", name: "Plan" },
];

test("keeps the last commands and modes that the agent said", () => {
  const events: TaskEvent[] = [
    { type: "ready", agent: "Agent", forgot: false },
    { type: "modes", modes, current: "ask" },
    { type: "commands", commands },
    { type: "modes", modes, current: "plan" },
    { type: "accepts", images: true },
  ];
  assert.deepEqual(addOffers(NOTHING, events), { commands, modes, current: "plan", live: true, images: true });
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
