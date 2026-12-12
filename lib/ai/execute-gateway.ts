import type { ChatMessage, WashingDecision } from "./data-washing";
import type { ProviderName, ProviderResult } from "./providers";

export type GatewayExecutionInput = {
  requestId: string;
  appId: string;
  userId: string;
  payerSource: "appblox";
  provider: ProviderName;
  model: string;
  apiKey: string;
  maxOutputTokens: number;
  washed: WashingDecision;
};

export type GatewayDependencies = {
  recordAudit(input: {
    requestId: string; appId: string; userId: string;
    declaredClassification: WashingDecision["declaredClassification"];
    effectiveClassification: WashingDecision["effectiveClassification"];
    detectedCategories: string[]; transformations: string[];
    redactions: WashingDecision["redactions"]; policyVersion: string;
    decision: WashingDecision["decision"]; payerSource: "appblox"; provider: ProviderName;
  }): Promise<{ error?: unknown }>;
  reserveUsage(input: {
    requestId: string; appId: string; payerSource: "appblox";
    provider: ProviderName; model: string; maxOutputTokens: number; inputChars: number;
  }): Promise<{ reservationId: string | null; error?: { code?: string } | null }>;
  callProvider(input: {
    provider: ProviderName; model: string; apiKey: string;
    messages: ChatMessage[]; maxOutputTokens: number;
  }): Promise<ProviderResult>;
  finalizeUsage(input: {
    reservationId: string; succeeded: boolean;
    inputTokens?: number | null; outputTokens?: number | null;
  }): Promise<unknown>;
};

export type GatewayExecutionResult =
  | { status: "audit_failed" }
  | { status: "blocked"; washed: WashingDecision }
  | { status: "reservation_failed"; limited: boolean }
  | { status: "provider_failed" }
  | { status: "success"; washed: WashingDecision; result: ProviderResult };

export async function executeWashedGatewayRequest(
  input: GatewayExecutionInput,
  dependencies: GatewayDependencies,
): Promise<GatewayExecutionResult> {
  try {
    const audit = await dependencies.recordAudit({
      requestId: input.requestId, appId: input.appId, userId: input.userId,
      declaredClassification: input.washed.declaredClassification,
      effectiveClassification: input.washed.effectiveClassification,
      detectedCategories: input.washed.detectedCategories,
      transformations: input.washed.transformations,
      redactions: input.washed.redactions, policyVersion: input.washed.policyVersion,
      decision: input.washed.decision, payerSource: input.payerSource, provider: input.provider,
    });
    if (audit.error) return { status: "audit_failed" };
  } catch {
    return { status: "audit_failed" };
  }

  if (input.washed.decision === "block") return { status: "blocked", washed: input.washed };

  const inputChars = input.washed.messages.reduce((sum, message) => sum + message.content.length, 0);
  let reservation: { reservationId: string | null; error?: { code?: string } | null };
  try {
    reservation = await dependencies.reserveUsage({
      requestId: input.requestId, appId: input.appId, payerSource: input.payerSource,
      provider: input.provider, model: input.model,
      maxOutputTokens: input.maxOutputTokens, inputChars,
    });
  } catch {
    return { status: "reservation_failed", limited: false };
  }
  if (reservation.error || !reservation.reservationId) {
    return { status: "reservation_failed", limited: reservation.error?.code === "54000" };
  }

  try {
    // This is the only message array passed to the provider dependency.
    const result = await dependencies.callProvider({
      provider: input.provider, model: input.model, apiKey: input.apiKey,
      messages: input.washed.messages, maxOutputTokens: input.maxOutputTokens,
    });
    await dependencies.finalizeUsage({
      reservationId: reservation.reservationId, succeeded: true,
      inputTokens: result.inputTokens, outputTokens: result.outputTokens,
    });
    return { status: "success", washed: input.washed, result };
  } catch {
    try {
      await dependencies.finalizeUsage({ reservationId: reservation.reservationId, succeeded: false });
    } catch {
      // Preserve provider failure; reservation reconciliation is an operational concern.
    }
    return { status: "provider_failed" };
  }
}
