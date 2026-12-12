import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getIsolatedRuntimeOrigin } from "@/lib/runtime/config";

type Context = { params: Promise<{ appId: string }> };
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit"), version: z.number().int().positive() }).strict(),
  z.object({
    action: z.literal("approve"), version: z.number().int().positive(),
    securityReviewed: z.literal(true), privacyReviewed: z.literal(true),
    contentRightsConfirmed: z.literal(true), reviewNote: z.string().max(2000).default(""),
  }).strict(),
  z.object({ action: z.literal("publish"), version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("rollback"), version: z.number().int().positive() }).strict(),
]);

export async function GET(_request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data: app, error } = await supabase.from("apps")
    .select("id, name, status, visibility, version, published_version, pending_version")
    .eq("id", appId).maybeSingle();
  if (error || !app) return NextResponse.json({ error: "App not found or access denied." }, { status: 404 });

  const [{ data: versions }, { data: approvals }, { data: events }] = await Promise.all([
    supabase.from("app_versions").select("version, created_at").eq("app_id", appId).order("version", { ascending: false }).limit(50),
    supabase.from("app_release_approvals").select("version, reviewed_by, reviewed_at, review_note").eq("app_id", appId),
    supabase.from("app_release_events").select("version, event_type, details, created_at").eq("app_id", appId).order("created_at", { ascending: false }).limit(50),
  ]);
  const runtime = getIsolatedRuntimeOrigin();
  return NextResponse.json({
    app, versions: versions ?? [], approvals: approvals ?? [], events: events ?? [],
    canPublish: runtime.ok, runtimeMessage: runtime.ok ? "" : runtime.reason,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: Context) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "A same-origin browser request is required." }, { status: 403 });
  }
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid release action or version." }, { status: 400 });

  const runtime = getIsolatedRuntimeOrigin();
  if (!runtime.ok) {
    return NextResponse.json({ error: "Publishing is disabled until the separately hosted HTTPS runtime is configured: " + runtime.reason }, { status: 503 });
  }

  const action = parsed.data;
  let rpcName: string;
  let args: Record<string, unknown>;
  if (action.action === "submit") {
    rpcName = "submit_app_release";
    args = { target_app_id: appId, target_version: action.version };
  } else if (action.action === "approve") {
    rpcName = "approve_app_release";
    args = {
      target_app_id: appId, target_version: action.version,
      security_reviewed: action.securityReviewed, privacy_reviewed: action.privacyReviewed,
      content_rights_confirmed: action.contentRightsConfirmed, review_note: action.reviewNote,
    };
  } else if (action.action === "publish") {
    rpcName = "publish_app_release";
    args = { target_app_id: appId, target_version: action.version };
  } else {
    rpcName = "rollback_app_release";
    args = { target_app_id: appId, target_version: action.version };
  }

  const { error } = await supabase.rpc(rpcName, args);
  if (error) return NextResponse.json({ error: error.message || "Release action was rejected." }, { status: 409 });
  return NextResponse.json({ ok: true, action: action.action, version: action.version }, { headers: { "Cache-Control": "no-store" } });
}
