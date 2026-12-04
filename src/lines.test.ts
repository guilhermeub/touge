import assert from "node:assert/strict";
import { test } from "node:test";
import { changed, changedIn, mark, rows } from "./lines.ts";

const kept = (n: number, text: string) => ({ old: n, new: n, text });
const removed = (n: number, text: string) => ({ old: n, new: null, text });
const added = (n: number, text: string) => ({ old: null, new: n, text });

test("pairs removed lines with the added lines that follow them", () => {
  const lines = [kept(1, "a"), removed(2, "b"), removed(3, "c"), added(2, "B"), kept(4, "d"), added(4, "e")];
  const texts = rows(lines).map((row) => [row.old?.text, row.new?.text]);
  assert.deepEqual(texts, [
    ["a", "a"],
    ["b", "B"],
    ["c", undefined],
    ["d", "d"],
    [undefined, "e"],
  ]);
});

test("puts a removed line next to the added line that it changed into", () => {
  const lines = [
    removed(1, "if (amount > charge.amount) {"),
    removed(2, "throw new RefundError('exceeds_charge');"),
    added(1, "const refunded = sum(charge.refunds);"),
    added(2, "if (amount > remaining) {"),
    added(3, "throw new RefundError('exceeds_remaining');"),
  ];
  const numbers = rows(lines).map((row) => [row.old?.old, row.new?.new]);
  assert.deepEqual(numbers, [
    [undefined, 1],
    [1, 2],
    [2, 3],
  ]);
});

test("finds the words that changed in a line", () => {
  const found = changed("  if (amount > charge.amount) {", "  if (amount > remaining) {");
  const cut = (text: string, ranges: [number, number][]) => ranges.map(([from, to]) => text.slice(from, to));
  assert.deepEqual(cut("  if (amount > charge.amount) {", found!.old), ["charge.amount"]);
  assert.deepEqual(cut("  if (amount > remaining) {", found!.new), ["remaining"]);
});

test("joins changes that only have spaces between them", () => {
  const found = changed("if (amount > total) {", "if (amount <= 0 || amount > total) {");
  assert.deepEqual(found, { old: [], new: [[11, 26]] });
});

test("says nothing about lines that are the same or have little in common", () => {
  assert.equal(changed("same", "same"), undefined);
  assert.equal(changed("const total = sum(items);", "return response.json();"), undefined);
  assert.equal(changed("x ".repeat(300), "y ".repeat(300)), undefined);
});

test("marks only the lines that replaced another", () => {
  const lines = [removed(1, "let a = 1;"), added(1, "let a = 2;"), added(2, "let b = 3;")];
  const ranges = changedIn(lines);
  assert.deepEqual(ranges.get(lines[0]), [[8, 9]]);
  assert.deepEqual(ranges.get(lines[1]), [[8, 9]]);
  assert.equal(ranges.has(lines[2]), false);
});

test("cuts colored pieces where the change starts and ends", () => {
  const pieces = [{ text: "let ", kind: "keyword" }, { text: "abc = 1" }];
  assert.deepEqual(mark(pieces, [[2, 5]]), [
    { text: "le", kind: "keyword", changed: false },
    { text: "t ", kind: "keyword", changed: true },
    { text: "a", changed: true },
    { text: "bc = 1", changed: false },
  ]);
  assert.deepEqual(mark(pieces), [
    { text: "let ", kind: "keyword", changed: false },
    { text: "abc = 1", changed: false },
  ]);
});
