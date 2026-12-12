import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { washMessages, type ChatMessage } from "@/lib/ai/data-washing";
import { callProvider, type ProviderName } from "@/lib/ai/providers";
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
  const { data: app, error: appError } = await supabase.from("apps").select("id, tenant_id, status").eq("id", parsed.data.appId).maybeSingle();
  if (appError || !app || !["draft", "published"].includes(app.status)) return NextResponse.json({ error: "App not found or unavailable." }, { status: 404 });
  const { data: membership } = await supabase.from("tenant_members").select("role").eq("tenant_id", app.tenant_id).eq("user_id", user.id).in("role", ["owner", "admin", "developer"]).maybeSingle();
  if (!membership) return NextResponse.json({ error: "Creator access to this app is required for this initial gateway." }, { status: 403 });
  const config = providerConfig();
  if (!config) return NextResponse.json({ error: "AppBlox AI provider is not configured with an allowed model and server-side credential." }, { status: 503 });
  const messages = parsed.data.messages as ChatMessage[];
  const inputChars = messages.reduce((sum, item) => sum + item.content.length, 0);
  if (inputChars < 1 || inputChars > 24_000) return NextResponse.json({ error: "Combined message content must be between 1 and 24,000 characters." }, { status: 400 });
  const washed = washMessages(messages, parsed.data.dataClassification);
  const requestId = crypto.randomUUID();
  try {
    // Elevated credentials remain on the server. User authentication and creator
    // membership were verified above using the caller's session before this write.
    const auditClient = createSupabaseAdminClient();
    const audit = await auditClient.rpc("record_ai_privacy_decision", {
      target_request_id: requestId, target_app_id: app.id, target_user_id: user.id,
      target_declared_classification: washed.declaredClassification,
      target_effective_classification: washed.effectiveClassification,
      target_detected_categories: washed.detectedCategories,
      target_transformations: washed.transformations, target_redaction_counts: washed.redactions,
      target_policy_version: washed.policyVersion, target_decision: washed.decision,
      target_payer_source: parsed.data.payerSource, target_provider: config.provider,
    });
    if (audit.error) return NextResponse.json({ error: "Could not record the privacy decision. Provider dispatch was stopped." }, { status: 503 });
  } catch {
    return NextResponse.json({ error: "Could not record the privacy decision. Provider dispatch was stopped." }, { status: 503 });
  }
  if (washed.decision === "block") return NextResponse.json({
    error: "This request contains data classified as sensitive and was blocked before external provider dispatch.",
    privacy: { decision: "block", effectiveClassification: washed.effectiveClassification, detectedCategories: washed.detectedCategories, policyVersion: washed.policyVersion },
  }, { status: 422, headers: { "Cache-Control": "no-store" } });
  const washedChars = washed.messages.reduce((sum, item) => sum + item.content.length, 0);
  const { data: reservationId, error: reserveError } = await supabase.rpc("reserve_ai_usage", {
    target_app_id: app.id, target_request_id: requestId, target_payer_source: parsed.data.payerSource,
    target_provider: config.provider, target_model: config.model,
    target_output_tokens: parsed.data.maxOutputTokens, target_input_chars: washedChars,
  });
  if (reserveError || !reservationId) {
    const limited = reserveError?.code === "54000";
    return NextResponse.json({ error: limited ? "Daily AI allowance reached for this app." : "Could not reserve AI usage. Verify the AI usage migration and creator permissions." }, { status: limited ? 429 : 403 });
  }
  try {
    const result = await callProvider({ provider: config.provider, model: config.model, apiKey: config.apiKey, messages: washed.messages, maxOutputTokens: parsed.data.maxOutputTokens });
    await supabase.rpc("finalize_ai_usage", { target_reservation_id: reservationId, request_succeeded: true, actual_input_tokens: result.inputTokens, actual_output_tokens: result.outputTokens });
    return NextResponse.json({
      text: result.text, usage: { inputTokens: result.inputTokens, outputTokens: result.outputTokens },
      privacy: { decision: "allow", declaredClassification: washed.declaredClassification, effectiveClassification: washed.effectiveClassification,
        detectedCategories: washed.detectedCategories, transformations: washed.transformations,
        redactions: washed.redactions, totalRedactions: washed.totalRedactions, policyVersion: washed.policyVersion },
      payerSource: "appblox", provider: config.provider, model: config.model,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    await supabase.rpc("finalize_ai_usage", { target_reservation_id: reservationId, request_succeeded: false });
    return NextResponse.json({ error: "The configured AI provider request failed. No alternate provider or payer was selected.", payerSource: "appblox" }, { status: 502 });
  }
}
