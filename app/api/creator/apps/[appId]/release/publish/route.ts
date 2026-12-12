import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getIsolatedRuntimeOrigin } from "@/lib/runtime/config";

type Context = { params: Promise<{ appId: string }> };

export async function POST(request: Request, context: Context) {
  const { appId } = await context.params;
  const runtime = getIsolatedRuntimeOrigin();
  if (!runtime.ok) {
    return NextResponse.json({ error: "Publishing is disabled until a separate HTTPS runtime origin is configured and validated." }, { status: 503 });
  }
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const raw = await request.json().catch(() => ({}));
  const notes = typeof raw?.notes === "string" ? raw.notes.slice(0, 2000) : "";
  const { data, error } = await supabase.rpc("publish_reviewed_app_release", {
    target_app_id: appId,
    reviewer_notes: notes,
  });
  if (error) {
    const denied = error.code === "42501";
    return NextResponse.json({ error: denied ? error.message : "Release could not be published. Verify a pending review, distinct reviewer, and immutable artifact." }, { status: denied ? 403 : 409 });
  }
  return NextResponse.json({ published: true, version: data }, { headers: { "Cache-Control": "no-store" } });
}
