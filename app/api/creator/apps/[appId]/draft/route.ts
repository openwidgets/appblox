import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const contentSchema = z.object({
  html: z.string().max(524288),
  css: z.string().max(262144),
  js: z.string().max(262144),
}).strict();

type Context = { params: Promise<{ appId: string }> };

async function readEditorBody(request: Request): Promise<{ data: unknown; error?: string; status?: number }> {
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > 1_100_000) {
    return { data: null, error: "Editor request is too large.", status: 413 };
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 1_100_000) {
    return { data: null, error: "Editor request is too large.", status: 413 };
  }
  try {
    return { data: JSON.parse(raw) };
  } catch {
    return { data: null, error: "Request body must be valid JSON.", status: 400 };
  }
}

export async function GET(_request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data: app, error: appError } = await supabase
    .from("apps").select("id, tenant_id, name, description, status, visibility, version")
    .eq("id", appId).maybeSingle();
  if (appError || !app) return NextResponse.json({ error: "App not found or access denied." }, { status: 404 });
  const { data: membership } = await supabase.from("tenant_members")
    .select("role").eq("tenant_id", app.tenant_id).eq("user_id", user.id)
    .in("role", ["owner", "admin", "developer"]).maybeSingle();
  if (!membership) return NextResponse.json({ error: "Creator access required." }, { status: 404 });
  if (!["draft", "published"].includes(app.status)) {
    return NextResponse.json({ error: "This app is not currently editable." }, { status: 409 });
  }

  const [{ data: draft }, { data: versions }, { data: releases }, { data: currentBuild }] = await Promise.all([
    supabase.from("app_drafts").select("html, css, js, updated_at").eq("app_id", appId).maybeSingle(),
    supabase.from("app_versions").select("version, created_at").eq("app_id", appId).order("version", { ascending: false }).limit(20),
    supabase.from("app_release_events").select("version, event_type, created_at, actor_id").eq("app_id", appId).order("created_at", { ascending: false }).limit(20),
    supabase.from("app_versions").select("html, css, js").eq("app_id", appId).eq("version", app.version).maybeSingle(),
  ]);

  return NextResponse.json({
    app,
    draft: draft ?? currentBuild ?? { html: "<main><h1>Your app starts here</h1><p>Edit this HTML to begin.</p></main>", css: "body { font-family: system-ui; padding: 2rem; }", js: "" },
    versions: versions ?? [],
    releases: releases ?? [],
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = await readEditorBody(request);
  if (body.error) return NextResponse.json({ error: body.error }, { status: body.status });
  const parsed = contentSchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "Editor content is invalid or too large." }, { status: 400 });

  const { data: app } = await supabase.from("apps")
    .select("id, tenant_id, status, visibility").eq("id", appId).maybeSingle();
  if (!app || !["draft", "published"].includes(app.status)) {
    return NextResponse.json({ error: "App not found or access denied." }, { status: 404 });
  }

  const { error } = await supabase.from("app_drafts").upsert({
    app_id: appId, tenant_id: app.tenant_id, ...parsed.data,
    updated_by: user.id, updated_at: new Date().toISOString(),
  }, { onConflict: "app_id" });
  if (error) return NextResponse.json({ error: "Could not save this draft. Check creator permissions and apply the editor migration." }, { status: 403 });

  return NextResponse.json({ saved: true, savedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const body = await readEditorBody(request);
  if (body.error) return NextResponse.json({ error: body.error }, { status: body.status });
  const parsed = contentSchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "Editor content is invalid or too large." }, { status: 400 });

  const { data, error } = await supabase.rpc("save_creator_app_version", {
    target_app_id: appId,
    source_html: parsed.data.html,
    source_css: parsed.data.css,
    source_js: parsed.data.js,
  });
  if (error) return NextResponse.json({ error: "Could not create a version. Save the draft and verify creator permissions and migration status." }, { status: 403 });
  return NextResponse.json({ version: data }, { status: 201 });
}
