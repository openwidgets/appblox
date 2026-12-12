import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import CreatorPublicationPanel from "@/components/CreatorPublicationPanel";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ appId: string }> };

export default async function CreatorAppReleasesPage({ params }: Context) {
  const { appId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: app } = await supabase.from("apps")
    .select("id, name, tenant_id").eq("id", appId).maybeSingle();
  if (!app) notFound();

  const { data: membership } = await supabase.from("tenant_members")
    .select("role").eq("tenant_id", app.tenant_id).eq("user_id", user.id).maybeSingle();
  if (!membership) notFound();

  return (
    <main className="shell studio-shell">
      <nav className="nav"><Link className="brand" href="/">AppBlox</Link><Link href="/studio">← Creator workspace</Link></nav>
      <section className="studio-hero">
        <p className="eyebrow">CREATOR RELEASE MANAGEMENT</p>
        <h1>{app.name}<br /><em>Release control.</em></h1>
        <p className="intro">Submit an immutable snapshot, complete the explicit review attestations, publish it, or roll back to an approved release.</p>
      </section>
      <CreatorPublicationPanel appId={app.id} />
      <footer>Creator review attestations are not an independent AppBlox security or content review. Production publication remains gated on runtime deployment and independent testing.</footer>
    </main>
  );
}
