import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ appId: string }> };
const policySchema = z.object({
  enabled: z.boolean(),
  dailyRequestsPerUser: z.number().int().min(1).max(100).default(10),
  maxOutputTokens: z.number().int().min(1).max(2048).default(1024),
}).strict();

export async function GET(_request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data: app } = await supabase.from("apps").select("id, tenant_id").eq("id", appId).maybeSingle();
  if (!app) return NextResponse.json({ error: "App not found." }, { status: 404 });
  const { data: membership } = await supabase.from("tenant_members").select("role")
    .eq("tenant_id", app.tenant_id).eq("user_id", user.id)
    .in("role", ["owner", "admin"]).maybeSingle();
  if (!membership) return NextResponse.json({ error: "App owner or admin access required." }, { status: 403 });
  const { data } = await supabase.from("app_ai_policies")
    .select("enabled, daily_requests_per_user, max_output_tokens, updated_at")
    .eq("app_id", appId).maybeSingle();
  return NextResponse.json({ policy: data ?? {
    enabled: false, daily_requests_per_user: 10, max_output_tokens: 1024, updated_at: null,
  } }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const body = policySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Provide valid AI enablement and per-user limits." }, { status: 400 });
  const { data, error } = await supabase.rpc("set_app_ai_policy", {
    target_app_id: appId, target_enabled: body.data.enabled,
    target_daily_requests: body.data.dailyRequestsPerUser,
    target_max_output_tokens: body.data.maxOutputTokens,
  });
  if (error) return NextResponse.json({ error: "Could not update the app AI policy. Owner or admin access is required." },
    { status: error.code === "42501" ? 403 : 400 });
  return NextResponse.json({ saved: !!data, policy: body.data }, { headers: { "Cache-Control": "no-store" } });
}
