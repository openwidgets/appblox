import test from "node:test";
import assert from "node:assert/strict";
import { parseParentOrigin, securityHeaders, createRuntimeServer } from "../server.mjs";

test("accepts a bare HTTPS parent origin", () => assert.equal(parseParentOrigin("https://appblox.example.com"), "https://appblox.example.com"));
test("allows HTTP only for local development", () => {
  assert.equal(parseParentOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.throws(() => parseParentOrigin("http://appblox.example.com"), /HTTPS/);
});
test("rejects wildcard, paths, credentials, queries and fragments", () => {
  for (const value of ["*", "https://appblox.example.com/", "https://user:pass@appblox.example.com",
    "https://appblox.example.com/path", "https://appblox.example.com?x=1", "https://appblox.example.com#fragment"]) assert.throws(() => parseParentOrigin(value));
});
test("pins frame ancestors and denies unnecessary browser capabilities", () => {
  const headers = securityHeaders("https://appblox.example.com");
  assert.match(headers["Content-Security-Policy"], /frame-ancestors https:\/\/appblox\.example\.com/);
  assert.doesNotMatch(headers["Content-Security-Policy"], /frame-ancestors[^;]*\*/);
  assert.match(headers["Permissions-Policy"], /camera=\(\)/);
  assert.equal(headers["Referrer-Policy"], "no-referrer");
});
test("serves the host only for a valid app/version and returns the pinned parent origin", async (t) => {
  const server = createRuntimeServer("https://appblox.example.com");
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  const base = "http://127.0.0.1:" + address.port;
  const invalid = await fetch(base + "/?appId=not-an-id&version=1");
  assert.equal(invalid.status, 400);
  const valid = await fetch(base + "/?appId=123e4567-e89b-42d3-a456-426614174000&version=3");
  assert.equal(valid.status, 200);
  assert.match(valid.headers.get("content-security-policy"), /frame-ancestors https:\/\/appblox\.example\.com/);
  assert.match(await valid.text(), /runtime-config\.js/);
  const config = await fetch(base + "/runtime-config.js");
  assert.match(await config.text(), /https:\/\/appblox\.example\.com/);
  const unknown = await fetch(base + "/secret");
  assert.equal(unknown.status, 404);
});
