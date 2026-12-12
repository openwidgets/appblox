import test from "node:test";
import assert from "node:assert/strict";
import { parseParentOrigin, securityHeaders } from "../server.mjs";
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
