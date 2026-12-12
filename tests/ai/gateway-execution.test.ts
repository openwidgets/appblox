import assert from "node:assert/strict";
import test from "node:test";
import { washMessages } from "../../lib/ai/data-washing";
import { executeWashedGatewayRequest, type GatewayDependencies } from "../../lib/ai/execute-gateway";

const baseInput = (content = "Contact person@example.com about the launch.") => ({
  requestId: "00000000-0000-4000-8000-000000000001",
  appId: "00000000-0000-4000-8000-000000000002",
  userId: "00000000-0000-4000-8000-000000000003",
  payerSource: "appblox" as const,
  provider: "openai" as const,
  model: "test-model",
  apiKey: "server-only-test-key",
  maxOutputTokens: 256,
  washed: washMessages([{ role: "user" as const, content }], "personal"),
});

function dependencies(overrides: Partial<GatewayDependencies> = {}) {
  const calls = { audit: 0, reserve: 0, provider: 0, finalize: 0 };
  const deps: GatewayDependencies = {
    recordAudit: async () => { calls.audit += 1; return {}; },
    reserveUsage: async () => { calls.reserve += 1; return { reservationId: "reservation-1" }; },
    callProvider: async () => {
      calls.provider += 1;
      return { text: "Safe response", inputTokens: 12, outputTokens: 8 };
    },
    finalizeUsage: async () => { calls.finalize += 1; return {}; },
    ...overrides,
  };
  return { deps, calls };
}

test("audit RPC error fails closed and never reserves or calls provider", async () => {
  const { deps, calls } = dependencies({
    recordAudit: async () => { calls.audit += 1; return { error: new Error("db unavailable") }; },
  });
  const result = await executeWashedGatewayRequest(baseInput(), deps);
  assert.equal(result.status, "audit_failed");
  assert.deepEqual(calls, { audit: 1, reserve: 0, provider: 0, finalize: 0 });
});

test("audit transport exception fails closed and never calls provider", async () => {
  const { deps, calls } = dependencies({
    recordAudit: async () => { calls.audit += 1; throw new Error("network down"); },
  });
  const result = await executeWashedGatewayRequest(baseInput(), deps);
  assert.equal(result.status, "audit_failed");
  assert.equal(calls.provider, 0);
  assert.equal(calls.reserve, 0);
});

test("blocked washing decision is audited but never reserved or dispatched", async () => {
  const input = baseInput("My medical record contains a diagnosis.");
  const { deps, calls } = dependencies();
  const result = await executeWashedGatewayRequest(input, deps);
  assert.equal(result.status, "blocked");
  assert.equal(calls.audit, 1);
  assert.equal(calls.reserve, 0);
  assert.equal(calls.provider, 0);
});

test("provider receives only transformed messages, never original input", async () => {
  const input = baseInput();
  const original = input.washed.messages[0].content;
  assert.ok(original.includes("[REDACTED]"));
  assert.ok(!original.includes("person@example.com"));
  let received: unknown;
  const { deps, calls } = dependencies({
    callProvider: async (providerInput) => {
      calls.provider += 1;
      received = providerInput.messages;
      return { text: "Safe response", inputTokens: 12, outputTokens: 8 };
    },
  });
  const result = await executeWashedGatewayRequest(input, deps);
  assert.equal(result.status, "success");
  assert.deepEqual(received, input.washed.messages);
  assert.ok(!JSON.stringify(received).includes("person@example.com"));
  assert.equal(calls.finalize, 1);
});

test("reservation failure prevents provider dispatch", async () => {
  const { deps, calls } = dependencies({
    reserveUsage: async () => { calls.reserve += 1; return { reservationId: null, error: { code: "54000" } }; },
  });
  const result = await executeWashedGatewayRequest(baseInput(), deps);
  assert.deepEqual(result, { status: "reservation_failed", limited: true });
  assert.equal(calls.provider, 0);
});

test("provider failure finalizes reservation as failed and does not retry another provider", async () => {
  let finalizedAs: boolean | undefined;
  const { deps, calls } = dependencies({
    callProvider: async () => { calls.provider += 1; throw new Error("provider offline"); },
    finalizeUsage: async (input) => { calls.finalize += 1; finalizedAs = input.succeeded; return {}; },
  });
  const result = await executeWashedGatewayRequest(baseInput(), deps);
  assert.equal(result.status, "provider_failed");
  assert.equal(finalizedAs, false);
  assert.equal(calls.provider, 1);
});
