import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const workspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
}).strict();

function toSlug(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)
    .replace(/-$/g, "");
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const parsed = workspaceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a workspace name between 2 and 80 characters." }, { status: 400 });
  }

  const baseSlug = toSlug(parsed.data.name);
  if (baseSlug.length < 2) {
    return NextResponse.json({ error: "Choose a name containing at least two letters or numbers." }, { status: 400 });
  }

  // Slug collisions are handled by the database unique constraint; no privileged
  // service-role credential is used by this request.
  const { data, error } = await supabase.rpc("create_creator_workspace", {
    workspace_name: parsed.data.name,
    workspace_slug: baseSlug,
  });

  if (error) {
    const conflict = error.code === "23505";
    return NextResponse.json(
      { error: conflict ? "That workspace URL is already taken. Add a distinctive word to the name." : "Could not create the workspace." },
      { status: conflict ? 409 : 400 },
    );
  }

  return NextResponse.json({ id: data, name: parsed.data.name, slug: baseSlug }, { status: 201 });
}
