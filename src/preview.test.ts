import assert from "node:assert/strict";
import { test } from "node:test";
import { addressOf, findAddress, local } from "./preview.ts";

test("finds the address that a dev server announces", () => {
  const vite = "  VITE v8.0.1  ready in 212 ms\n\n  ➜  Local:   http://localhost:5173/\n  ➜  Network: use --host to expose\n";
  assert.equal(findAddress(vite), "http://localhost:5173/");
  const next = "   ▲ Next.js 16.1\n   - Local:        http://localhost:3000\n   - Network:      http://192.168.0.12:3000\n";
  assert.equal(findAddress(next), "http://localhost:3000/");
  assert.equal(findAddress("Listening on http://127.0.0.1:8000."), "http://127.0.0.1:8000/");
  assert.equal(findAddress("Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ..."), "http://localhost:8000/");
  assert.equal(findAddress("server at http://[::1]:4000/docs, ready"), "http://[::1]:4000/docs");
  assert.equal(findAddress("Compiling...\nDone"), undefined);
});

test("skips addresses of other computers", () => {
  const output = "Docs: https://vite.dev/guide\nNetwork: http://192.168.0.12:5173/\nLocal: http://localhost:5173/app\n";
  assert.equal(findAddress(output), "http://localhost:5173/app");
  assert.equal(findAddress("see https://example.com"), undefined);
});

test("takes only pages of this computer", () => {
  assert.equal(local("localhost:3000"), "http://localhost:3000/");
  assert.equal(local("https://localhost:8443/a?b=1"), "https://localhost:8443/a?b=1");
  assert.equal(local("http://0.0.0.0:8000"), "http://localhost:8000/");
  for (const other of [
    "https://example.com",
    "http://localhost.example.com",
    "http://localhost@example.com/",
    "http://user:pass@localhost:3000/",
    "http://192.168.0.12:3000",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "",
  ]) {
    assert.equal(local(other), undefined, other);
  }
});

test("the repository's own address comes before the printed one", () => {
  const output = "Local: http://localhost:5173/";
  assert.equal(addressOf(output, ""), "http://localhost:5173/");
  assert.equal(addressOf(output, " localhost:4000/admin "), "http://localhost:4000/admin");
  // One that is not local is as good as none.
  assert.equal(addressOf(output, "https://example.com"), "http://localhost:5173/");
  assert.equal(addressOf("", ""), undefined);
});
