import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser, isValidUuid, sameOriginMutation, readJsonLimited } from "@/lib/apps/storage";

type RouteContext = { params: Promise<{ appId: string }> };

const grantSchema = z.object({
  actions: z.array(z.enum(["read", "write"])).min(1).max(2).refine((items) => new Set(items).size === items.length),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

export async function GET(_request: Request, context: RouteContext) {
  const { appId } = await context.params;
  if (!isValidUuid(appId)) return NextResponse.json({ error: "Invalid app ID." }, { status: 400 });
  const { supabase, user } = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data, error } = await supabase.rpc("list_app_storage_consents", { p_app_id: appId });
  if (error) {
    if (error.code === "P0002") return NextResponse.json({ error: "Published app not found." }, { status: 404 });
    return NextResponse.json({ error: "Could not list app storage permissions." }, { status: 500 });
  }
  return NextResponse.json({ grants: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: RouteContext) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "Expected application/json." }, { status: 415 });
  }
  const { appId } = await context.params;
  if (!isValidUuid(appId)) return NextResponse.json({ error: "Invalid app ID." }, { status: 400 });
  const { supabase, user } = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = await readJsonLimited(request, 4096);
  if (!body.ok) return NextResponse.json({ error: body.status === 413 ? "Request body is too large." : "Invalid JSON body." }, { status: body.status });
  const parsed = grantSchema.safeParse(body.value);
  if (!parsed.success) return NextResponse.json({ error: "Select read and/or write access and a valid optional expiry." }, { status: 400 });
  const expiresAt = parsed.data.expiresAt ?? null;
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
    return NextResponse.json({ error: "Consent expiry must be in the future." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("grant_app_storage_consent", {
    p_app_id: appId,
    p_actions: parsed.data.actions,
    p_expires_at: expiresAt,
  });
  if (error) {
    if (error.code === "P0002") return NextResponse.json({ error: "Published app not found." }, { status: 404 });
    return NextResponse.json({ error: "Could not create app storage consent." }, { status: error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500 });
  }
  return NextResponse.json({ grantId: data, actions: parsed.data.actions, expiresAt }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request, context: RouteContext) {
  if (!sameOriginMutation(request)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  const { appId } = await context.params;
  if (!isValidUuid(appId)) return NextResponse.json({ error: "Invalid app ID." }, { status: 400 });
  const grantId = new URL(request.url).searchParams.get("grantId");
  if (!grantId || !isValidUuid(grantId)) return NextResponse.json({ error: "A valid grant ID is required." }, { status: 400 });
  const { supabase, user } = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data, error } = await supabase.rpc("revoke_app_storage_consent", {
    p_app_id: appId,
    p_grant_id: grantId,
  });
  if (error) return NextResponse.json({ error: "Could not revoke app storage consent." }, { status: 500 });
  return NextResponse.json({ revoked: data === true }, { headers: { "Cache-Control": "no-store" } });
}
