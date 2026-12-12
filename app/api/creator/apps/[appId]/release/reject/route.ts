import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ appId: string }> };

export async function POST(request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const raw = await request.json().catch(() => ({}));
  const notes = typeof raw?.notes === "string" ? raw.notes.trim().slice(0, 2000) : "";
  if (notes.length < 8) return NextResponse.json({ error: "Provide review feedback of at least 8 characters." }, { status: 400 });

  const { data, error } = await supabase.rpc("reject_app_release_review", {
    target_app_id: appId,
    reviewer_notes: notes,
  });
  if (error) {
    const denied = error.code === "42501";
    return NextResponse.json({ error: denied ? error.message : "Release could not be rejected. Verify a pending review and distinct reviewer." }, { status: denied ? 403 : 409 });
  }
  return NextResponse.json({ rejected: Boolean(data) }, { headers: { "Cache-Control": "no-store" } });
}
