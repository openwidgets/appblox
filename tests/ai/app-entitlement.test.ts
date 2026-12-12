import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAppAiEntitlement } from "../../lib/ai/app-entitlement";

const base = {
  appStatus: "published", appVisibility: "public", isCreator: false,
  hasActiveInstallation: true, aiEnabled: true,
  requestedOutputTokens: 512, policyMaxOutputTokens: 1024,
};

test("allows an installed user when a public published app enables AI", () => {
  assert.deepEqual(evaluateAppAiEntitlement(base), { allowed: true, principal: "installed_user" });
});

test("rejects a user without an active installation", () => {
  assert.deepEqual(evaluateAppAiEntitlement({ ...base, hasActiveInstallation: false }),
    { allowed: false, reason: "not_installed" });
});

test("rejects installations for private or unpublished apps", () => {
  assert.deepEqual(evaluateAppAiEntitlement({ ...base, appVisibility: "private" }),
    { allowed: false, reason: "app_not_publicly_published" });
  assert.deepEqual(evaluateAppAiEntitlement({ ...base, appStatus: "draft" }),
    { allowed: false, reason: "app_not_publicly_published" });
});

test("rejects end-user access when the creator has not enabled AI", () => {
  assert.deepEqual(evaluateAppAiEntitlement({ ...base, aiEnabled: false }),
    { allowed: false, reason: "ai_disabled" });
});

test("enforces the creator-configured output ceiling", () => {
  assert.deepEqual(evaluateAppAiEntitlement({ ...base, requestedOutputTokens: 2048 }),
    { allowed: false, reason: "output_limit_exceeded" });
});

test("allows a creator to test a draft while respecting the AI policy", () => {
  assert.deepEqual(evaluateAppAiEntitlement({
    ...base, appStatus: "draft", appVisibility: "private", isCreator: true,
    hasActiveInstallation: false,
  }), { allowed: true, principal: "creator" });
});

test("creators do not bypass the creator-enabled AI policy or output ceiling", () => {
  assert.deepEqual(evaluateAppAiEntitlement({
    ...base, isCreator: true, aiEnabled: false,
  }), { allowed: false, reason: "ai_disabled" });
});
