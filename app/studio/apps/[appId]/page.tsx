import { notFound, redirect } from "next/navigation";
import CreatorAppEditor from "@/components/CreatorAppEditor";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ appId: string }> };

export default async function CreatorAppEditorPage({ params }: Context) {
  const { appId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: app } = await supabase.from("apps")
    .select("id, name, description, status, visibility")
    .eq("id", appId).maybeSingle();
  if (!app || app.status !== "draft" || app.visibility !== "private") notFound();

  const runtimeOrigin = process.env.NEXT_PUBLIC_APPBLOX_RUNTIME_ORIGIN ?? "";
  return (
    <main className="shell studio-shell">
      <nav className="nav"><a className="brand" href="/">AppBlox</a><a href="/studio">← Creator workspace</a></nav>
      <CreatorAppEditor appId={app.id} appName={app.name} runtimeOrigin={runtimeOrigin} />
    </main>
  );
}
