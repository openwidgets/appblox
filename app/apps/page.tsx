import { redirect } from "next/navigation";
import AppCatalogue from "@/components/AppCatalogue";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppsPage() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: apps }, { data: installations }] = await Promise.all([
    supabase.from("apps")
      .select("id, name, slug, description, published_version")
      .eq("status", "published").eq("visibility", "public")
      .order("created_at", { ascending: false }),
    supabase.from("app_installations").select("app_id")
      .eq("user_id", user.id).is("revoked_at", null),
  ]);
  const installedIds = (installations ?? []).map((item) => item.app_id);\n  const publicApps = (apps ?? []).map((app) => ({ ...app, version: app.published_version ?? 0 }));
  return (
    <main className="shell catalogue-shell">
      <nav className="nav">
        <a className="brand" href="/">AppBlox</a>
        <span><a href="/studio">Creator Studio</a> · {user.email ?? "Signed in"}</span>
      </nav>
      <header className="catalogue-hero">
        <p className="eyebrow">DISCOVER · INSTALL · USE</p>
        <h1>Apps made for<br /><em>what comes next.</em></h1>
        <p className="intro">Install public apps to add them to your AppBlox account. Each installation is separate and can be revoked at any time.</p>
      </header>
      <AppCatalogue apps={publicApps} installedIds={installedIds} />
      <footer>Installing an app does not grant access to your private vault or other app data. Separate permissions are required.</footer>
    </main>
  );
}
