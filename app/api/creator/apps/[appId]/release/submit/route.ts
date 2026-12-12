import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ appId: string }> };

export async function POST(_request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { data, error } = await supabase.rpc("request_app_release_review", { target_app_id: appId });
  if (error) {
    const denied = error.code === "42501";
    return NextResponse.json({ error: denied ? "Creator access required." : error.message }, { status: denied ? 403 : 400 });
  }
  return NextResponse.json({ submitted: true, reviewId: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
