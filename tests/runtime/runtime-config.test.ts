import test from "node:test";
import assert from "node:assert/strict";
import { getIsolatedRuntimeOrigin } from "../../lib/runtime/config";

test("accepts a distinct HTTPS runtime origin", () => {
  assert.deepEqual(
    getIsolatedRuntimeOrigin("https://runtime.example.test", "https://app.example.test"),
    { ok: true, origin: "https://runtime.example.test" },
  );
});

test("fails closed when runtime is not configured", () => {
  assert.equal(getIsolatedRuntimeOrigin("", "https://app.example.test").ok, false);
});

test("rejects same-origin runtime", () => {
  assert.equal(getIsolatedRuntimeOrigin("https://app.example.test", "https://app.example.test").ok, false);
});

test("rejects non-HTTPS production runtime", () => {
  assert.equal(getIsolatedRuntimeOrigin("http://runtime.example.test", "https://app.example.test").ok, false);
});

test("rejects runtime paths and credentials", () => {
  assert.equal(getIsolatedRuntimeOrigin("https://runtime.example.test/player", "https://app.example.test").ok, false);
  assert.equal(getIsolatedRuntimeOrigin("https://user:pass@runtime.example.test", "https://app.example.test").ok, false);
});
