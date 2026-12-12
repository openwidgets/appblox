import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../runtime.js", import.meta.url), "utf8");

test("parent handshake is pinned to the configured exact origin and source", () => {
  assert.match(source, /event\.source !== window\.parent \|\| event\.origin !== config\.parentOrigin/);
  assert.match(source, /data\.type !== "APPBLOX_RUNTIME_INIT"/);
  assert.match(source, /data\.appId !== appId/);
  assert.match(source, /data\.version !== version/);
  assert.match(source, /!noncePattern\.test\(data\.nonce\)/);
  assert.match(source, /event\.ports\.length !== 1/);
});

test("creator code runs only in a nested opaque-origin sandbox", () => {
  assert.match(source, /setAttribute\("sandbox", "allow-scripts"\)/);
  assert.doesNotMatch(source, /allow-same-origin/);
  assert.match(source, /event\.origin !== "null"/);
  assert.match(source, /connect-src 'none'/);
  assert.match(source, /frame-src 'none'/);
  assert.match(source, /navigate-to 'none'/);
});

test("the only wildcard postMessage is the one-time opaque-origin port transfer", () => {
  const matches = source.match(/postMessage\([^;]+\);/gs) ?? [];
  const wildcard = matches.filter((entry) => /,\s*"\*"/.test(entry));
  assert.equal(wildcard.length, 1);
  assert.match(wildcard[0], /APPBLOX_CHILD_INIT/);
  assert.match(wildcard[0], /channel\.port2/);
});

test("storage bridge is bounded and app/version/nonce scoped", () => {
  assert.match(source, /pendingStorageRequests\.size >= 8/);
  assert.match(source, /bridgeRequestTimes\.length >= 60/);
  assert.match(source, /data\.appId === appId/);
  assert.match(source, /data\.version === version/);
  assert.match(source, /data\.nonce === sessionNonce/);
});
