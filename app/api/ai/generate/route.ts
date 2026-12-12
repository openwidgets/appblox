import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { washMessages, type ChatMessage } from "@/lib/ai/data-washing";
import { callProvider, type ProviderName } from "@/lib/ai/providers";
import { executeWashedGatewayRequest } from "@/lib/ai/execute-gateway";
import { evaluateAppAiEntitlement } from "@/lib/ai/app-entitlement";
export const runtime = "nodejs";
const requestSchema = z.object({
  appId: z.string().uuid(), payerSource: z.enum(["appblox", "user_byok", "creator_byok"]),
  externalProcessingConsent: z.literal(true), dataClassification: z.enum(["general", "personal", "sensitive"]),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(12_000) }).strict()).min(1).max(20),
  maxOutputTokens: z.number().int().min(1).max(2048).default(1024),
}).strict();
function providerConfig(): { provider: ProviderName; model: string; apiKey: string } | null {
  const provider = process.env.APPBLOX_AI_PROVIDER, model = process.env.APPBLOX_AI_MODEL;
  const allowed = (process.env.APPBLOX_AI_ALLOWED_MODELS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if ((provider !== "openai" && provider !== "anthropic") || !model || !allowed.includes(model)) return null;
  const apiKey = provider === "openai" ? process.env.APPBLOX_OPENAI_API_KEY : process.env.APPBLOX_ANTHROPIC_API_KEY;
  return apiKey ? { provider, model, apiKey } : null;
}
export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 260_000) return NextResponse.json({ error: "AI request is too large." }, { status: 413 });
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > 260_000) return NextResponse.json({ error: "AI request is too large." }, { status: 413 });
  let raw: unknown;
  try { raw = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }); }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Provide a valid app, payer choice, consent, classification and message list." }, { status: 400 });
  if (parsed.data.payerSource !== "appblox") return NextResponse.json({ error: "The selected payer source is not connected yet. AppBlox will not silently switch to another payer." }, { status: 501 });
  const { data: app, error: appError } = await supabase.from("apps").select("id, tenant_id, status, visibility").eq("id", parsed.data.appId).maybeSingle();
  if (appError || !app || !["draft", "published"].includes(app.status)) return NextResponse.json({ error: "App not found or unavailable." }, { status: 404 });
  const { data: membership } = await supabase.from("tenant_members").select("role")
    .eq("tenant_id", app.tenant_id).eq("user_id", user.id)
    .in("role", ["owner", "admin", "developer"]).maybeSingle();
  const isCreator = !!membership;
  let hasActiveInstallation = false;
  if (!isCreator) {
    const { data: installation } = await supabase.from("app_installations")
      .select("id").eq("app_id", app.id).eq("tenant_id", app.tenant_id)
      .eq("user_id", user.id).is("revoked_at", null).maybeSingle();
    hasActiveInstallation = !!installation;
  }
  const { data: aiPolicy } = await supabase.from("app_ai_policies")
    .select("enabled, max_output_tokens").eq("app_id", app.id).maybeSingle();
  const entitlement = evaluateAppAiEntitlement({
    appStatus: app.status, appVisibility: app.visibility, isCreator,
    hasActiveInstallation, aiEnabled: !!aiPolicy?.enabled,
    requestedOutputTokens: parsed.data.maxOutputTokens,
    policyMaxOutputTokens: aiPolicy?.max_output_tokens ?? 0,
  });
  if (!entitlement.allowed) {
    const message = entitlement.reason === "not_installed"
      ? "Install this published app before using its AI features."
      : entitlement.reason === "ai_disabled"
        ? "AI features are not enabled by this app's creator."
        : entitlement.reason === "output_limit_exceeded"
          ? "Requested output exceeds this app AI policy."
          : "Only published public apps are available to installed users.";
    return NextResponse.json({ error: message }, { status: 403 });
  }
  const config = providerConfig();
  if (!config) return NextResponse.json({ error: "AppBlox AI provider is not configured with an allowed model and server-side credential." }, { status: 503 });
  const messages = parsed.data.messages as ChatMessage[];
  const inputChars = messages.reduce((sum, item) => sum + item.content.length, 0);
  if (inputChars < 1 || inputChars > 24_000) return NextResponse.json({ error: "Combined message content must be between 1 and 24,000 characters." }, { status: 400 });
  const washed = washMessages(messages, parsed.data.dataClassification);
  const requestId = crypto.randomUUID();
  const execution = await executeWashedGatewayRequest({
    requestId, appId: app.id, userId: user.id, payerSource: "appblox",
    provider: config.provider, model: config.model, apiKey: config.apiKey,
    maxOutputTokens: parsed.data.maxOutputTokens, washed,
  }, {
    recordAudit: async (auditInput) => {
      try {
        const auditClient = createSupabaseAdminClient();
        return await auditClient.rpc("record_ai_privacy_decision", {
          target_request_id: auditInput.requestId, target_app_id: auditInput.appId,
          target_user_id: auditInput.userId,
          target_declared_classification: auditInput.declaredClassification,
          target_effective_classification: auditInput.effectiveClassification,
          target_detected_categories: auditInput.detectedCategories,
          target_transformations: auditInput.transformations,
          target_redaction_counts: auditInput.redactions,
          target_policy_version: auditInput.policyVersion, target_decision: auditInput.decision,
          target_payer_source: auditInput.payerSource, target_provider: auditInput.provider,
        });
      } catch {
        return { error: new Error("Audit writer unavailable") };
      }
    },
    reserveUsage: async (reservationInput) => {
      const { data, error } = await supabase.rpc("reserve_ai_usage", {
        target_app_id: reservationInput.appId, target_request_id: reservationInput.requestId,
        target_payer_source: reservationInput.payerSource,
        target_provider: reservationInput.provider, target_model: reservationInput.model,
        target_output_tokens: reservationInput.maxOutputTokens,
        target_input_chars: reservationInput.inputChars,
      });
      return { reservationId: data as string | null, error };
    },
    callProvider,
    finalizeUsage: async (finalizeInput) => supabase.rpc("finalize_ai_usage", {
      target_reservation_id: finalizeInput.reservationId,
      request_succeeded: finalizeInput.succeeded,
      actual_input_tokens: finalizeInput.inputTokens ?? null,
      actual_output_tokens: finalizeInput.outputTokens ?? null,
    }),
  });

  if (execution.status === "audit_failed") return NextResponse.json({
    error: "Could not record the privacy decision. Provider dispatch was stopped.",
  }, { status: 503 });
  if (execution.status === "blocked") return NextResponse.json({
    error: "This request contains data classified as sensitive and was blocked before external provider dispatch.",
    privacy: { decision: "block", effectiveClassification: washed.effectiveClassification,
      detectedCategories: washed.detectedCategories, policyVersion: washed.policyVersion },
  }, { status: 422, headers: { "Cache-Control": "no-store" } });
  if (execution.status === "reservation_failed") return NextResponse.json({
    error: execution.limited ? "Daily AI allowance reached for this app."
      : "Could not reserve AI usage. Verify the AI usage migration and creator permissions.",
  }, { status: execution.limited ? 429 : 403 });
  if (execution.status === "provider_failed") return NextResponse.json({
    error: "The configured AI provider request failed. No alternate provider or payer was selected.",
    payerSource: "appblox",
  }, { status: 502 });

  const result = execution.result;
  return NextResponse.json({
    text: result.text, usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens },
    privacy: { decision: "allow", declaredClassification: washed.declaredClassification,
      effectiveClassification: washed.effectiveClassification, detectedCategories: washed.detectedCategories,
      transformations: washed.transformations, redactions: washed.redactions,
      totalRedactions: washed.totalRedactions, policyVersion: washed.policyVersion },
    payerSource: "appblox", provider: config.provider, model: config.model,
  }, { headers: { "Cache-Control": "no-store" } });
}
