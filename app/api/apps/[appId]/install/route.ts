import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ appId: string }> };

export async function POST(_request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data, error } = await supabase.rpc("install_public_app", { target_app_id: appId });
  if (error) return NextResponse.json({
    error: error.code === "P0002" ? "Published public app not found." : "Could not install this app.",
  }, { status: error.code === "P0002" ? 404 : 400 });
  return NextResponse.json({ installed: true, installationId: data }, {
    status: 201, headers: { "Cache-Control": "no-store" },
  });
}

export async function DELETE(_request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { data, error } = await supabase.rpc("uninstall_public_app", { target_app_id: appId });
  if (error) return NextResponse.json({ error: "Could not uninstall this app." }, { status: 400 });
  return NextResponse.json({ uninstalled: !!data }, { headers: { "Cache-Control": "no-store" } });
}
