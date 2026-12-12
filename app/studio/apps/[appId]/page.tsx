import { notFound, redirect } from "next/navigation";
import CreatorAppEditor from "@/components/CreatorAppEditor";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getIsolatedRuntimeOrigin } from "@/lib/runtime/config";

type Context = { params: Promise<{ appId: string }> };

export default async function CreatorAppEditorPage({ params }: Context) {
  const { appId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: app } = await supabase.from("apps")
    .select("id, tenant_id, name, description, status, visibility")
    .eq("id", appId).maybeSingle();
  if (!app || !["draft", "published"].includes(app.status)) notFound();
  const { data: membership } = await supabase.from("tenant_members")
    .select("role").eq("tenant_id", app.tenant_id).eq("user_id", user.id)
    .in("role", ["owner", "admin", "developer"]).maybeSingle();
  if (!membership) notFound();

  const runtime = getIsolatedRuntimeOrigin();
  return (
    <main className="shell studio-shell">
      <nav className="nav"><a className="brand" href="/">AppBlox</a><a href="/studio">← Creator workspace</a></nav>
      <CreatorAppEditor appId={app.id} appName={app.name} runtimeOrigin={runtime.ok ? runtime.origin : ""} />
    </main>
  );
}
