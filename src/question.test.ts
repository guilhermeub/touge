import assert from "node:assert/strict";
import test from "node:test";
import type { Field } from "./backend.ts";
import { answer, page, problem, said, start } from "./question.ts";

const name: Field = { name: "name", required: true, kind: "text", min: 2, max: 5, format: null, default: null };
const mail: Field = { name: "mail", required: false, kind: "text", min: null, max: null, format: "email", default: null };
const port: Field = { name: "port", required: false, kind: "number", integer: true, min: 1, max: 65535, default: 5432 };
const tls: Field = { name: "tls", required: false, kind: "toggle", default: null };
const options = [{ value: "pg", title: "Postgres" }, { value: "my", title: "MySQL" }];
const db: Field = { name: "db", required: true, kind: "choice", options, default: "pg" };
const tags: Field = { name: "tags", required: false, kind: "choices", options, min: null, max: 1, default: [] };
const fields = [name, mail, port, tls, db, tags];

test("a question starts with what the agent proposes", () => {
  assert.deepEqual(start(fields), { name: "", mail: "", port: "5432", tls: false, db: "pg", tags: [] });
});

test("a value is checked against what the agent asked for", () => {
  assert.deepEqual(problem(name, " "), { key: "required" });
  assert.deepEqual(problem(name, "a"), { key: "tooShort", limit: 2 });
  assert.deepEqual(problem(name, "abcdef"), { key: "tooLong", limit: 5 });
  assert.equal(problem(name, "abc"), undefined);
  // What is not required may stay empty.
  assert.equal(problem(mail, ""), undefined);
  assert.deepEqual(problem(mail, "nobody"), { key: "email" });
  assert.equal(problem(mail, "a@b.c"), undefined);
  assert.deepEqual(problem(port, "many"), { key: "number" });
  assert.deepEqual(problem(port, "1.5"), { key: "integer" });
  assert.deepEqual(problem(port, "0"), { key: "tooSmall", limit: 1 });
  assert.deepEqual(problem(port, "70000"), { key: "tooLarge", limit: 65535 });
  assert.deepEqual(problem(db, ""), { key: "required" });
  assert.deepEqual(problem(tags, ["pg", "my"]), { key: "tooMany", limit: 1 });
  assert.equal(problem(tags, []), undefined);
  assert.deepEqual(problem({ ...tags, min: 1 }, []), { key: "tooFew", limit: 1 });
});

test("an answer has each value in its own type, without the empty ones", () => {
  const draft = { name: " Ana ", mail: "", port: "5433", tls: true, db: "my", tags: [] };
  assert.deepEqual(answer(fields, draft), { name: "Ana", port: 5433, tls: true, db: "my" });
  const when: Field = { name: "when", required: false, kind: "text", min: null, max: null, format: "dateTime", default: null };
  assert.match(answer([when], { when: "2026-12-06T10:30" }).when as string, /^2026-12-06T\d\d:30:00\.000Z$/);
});

test("an answer is read with the titles of its options", () => {
  assert.equal(said(db, "my"), "MySQL");
  assert.equal(said(tags, ["pg", "my"]), "Postgres, MySQL");
  assert.equal(said(port, 5433), "5433");
  assert.equal(said(undefined, true), "true");
});

test("the address of a page is split around the place it leads to", () => {
  const plain = page("https://agent.example.com:8443/connect?id=1#top");
  assert.deepEqual(plain, { before: "https://", host: "agent.example.com:8443", after: "/connect?id=1#top", odd: false });
  assert.deepEqual(page("http://localhost:3000/"), { before: "http://", host: "localhost:3000", after: "/", odd: false });
  // A name that is not written as it is read may pass for another.
  assert.equal(page("https://xn--pple-43d.com/")?.odd, true);
  assert.equal(page("https://login.xn--pple-43d.com/")?.odd, true);
  assert.equal(page("https://xn.example.com/")?.odd, false);
  assert.equal(page("not an address"), undefined);
});
