import assert from "node:assert/strict";
import test from "node:test";
import type { TaskEvent } from "./backend.ts";
import { addUsage, nearlyFull, price, tokens } from "./usage.ts";

test("keeps the last usage that the agent said", () => {
  const events: TaskEvent[] = [
    { type: "usage", used: 10, size: 200 },
    { type: "interrupted" },
    { type: "usage", used: 53, size: 200, cost: { amount: 0.5, currency: "USD" } },
  ];
  const last = { used: 53, size: 200, cost: { amount: 0.5, currency: "USD" } };
  assert.deepEqual(addUsage(undefined, events), last);
  // An agent that stops, or says nothing, leaves what was known.
  assert.equal(addUsage(last, [{ type: "interrupted" }]), last);
  assert.equal(addUsage(undefined, []), undefined);
});

test("a context is nearly full from four fifths on", () => {
  assert.equal(nearlyFull({ used: 159_999, size: 200_000 }), false);
  assert.equal(nearlyFull({ used: 160_000, size: 200_000 }), true);
  assert.equal(nearlyFull({ used: 5, size: 0 }), false);
});

test("writes tokens short and a cost in its unit", () => {
  assert.equal(tokens(950, "en"), "950");
  assert.equal(tokens(53_000, "en"), "53K");
  assert.equal(tokens(1_250_000, "en"), "1.3M");
  assert.equal(price({ amount: 0.045, currency: "USD" }, "en"), "$0.05");
  assert.equal(price({ amount: 12.5, currency: "credits" }, "en"), "12.5 credits");
  assert.equal(price({ amount: 3, currency: "ZZZ9" }, "en"), "3 ZZZ9");
});
