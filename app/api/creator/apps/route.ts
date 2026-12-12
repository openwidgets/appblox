import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const appSchema = z.object({
  tenantId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
}).strict();

function toSlug(value: string) {
  return value.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48)
    .replace(/-$/g, "");
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const parsed = appSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide a valid workspace and an app name between 2 and 80 characters." }, { status: 400 });
  }

  const slug = toSlug(parsed.data.name);
  if (slug.length < 2) return NextResponse.json({ error: "App name must contain letters or numbers." }, { status: 400 });

  const { data, error } = await supabase
    .from("apps")
    .insert({
      tenant_id: parsed.data.tenantId,
      name: parsed.data.name,
      slug,
      description: parsed.data.description,
      visibility: "private",
      status: "draft",
    })
    .select("id, tenant_id, name, slug, description, visibility, status, version, created_at")
    .single();

  if (error) {
    const conflict = error.code === "23505";
    return NextResponse.json(
      { error: conflict ? "An app with a similar name already exists in this workspace." : "Could not create the app. Check that you have creator access to this workspace." },
      { status: conflict ? 409 : 403 },
    );
  }

  return NextResponse.json({ app: data }, { status: 201 });
}
