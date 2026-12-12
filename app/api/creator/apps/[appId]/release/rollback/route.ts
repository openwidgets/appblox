import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ appId: string }> };
const schema = z.object({
  version: z.number().int().positive(),
  reason: z.string().trim().min(8).max(1000),
}).strict();

export async function POST(request: Request, context: Context) {
  const { appId } = await context.params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a version and provide a rollback reason of at least 8 characters." }, { status: 400 });

  const { data, error } = await supabase.rpc("rollback_app_release", {
    target_app_id: appId,
    target_version: parsed.data.version,
    rollback_reason: parsed.data.reason,
  });
  if (error) {
    const denied = error.code === "42501";
    return NextResponse.json({ error: denied ? error.message : "Rollback failed. Verify the target version and current published release." }, { status: denied ? 403 : 409 });
  }
  return NextResponse.json({ rolledBack: true, version: data }, { headers: { "Cache-Control": "no-store" } });
}
