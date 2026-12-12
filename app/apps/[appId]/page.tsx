import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AppRuntimeFrame from "@/components/AppRuntimeFrame";
import { createRuntimeDocument } from "@/lib/runtime/document";
import { getIsolatedRuntimeOrigin } from "@/lib/runtime/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ appId: string }> };

export default async function InstalledAppPage({ params }: Context) {
  const { appId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: app, error: appError } = await supabase.from("apps")
    .select("id, name, slug, description, version, published_version, status, visibility")
    .eq("id", appId).maybeSingle();
  if (appError || !app || app.status !== "published" || app.visibility !== "public") notFound();

  const { data: installation, error: installError } = await supabase.from("app_installations")
    .select("id").eq("app_id", appId).eq("user_id", user.id).is("revoked_at", null).maybeSingle();
  if (installError || !installation) {
    return (
      <main className="shell catalogue-shell">
        <nav className="nav"><Link className="brand" href="/">AppBlox</Link><Link href="/apps">← App catalogue</Link></nav>
        <section className="catalogue-hero">
          <p className="eyebrow">INSTALLATION REQUIRED</p>
          <h1>{app.name}</h1>
          <p className="intro">Install this public app before launching it. Installation is separate from permissions to access your private data.</p>
          <Link className="secondary" href="/apps">Return to app catalogue</Link>
        </section>
      </main>
    );
  }

  const { data: version, error: versionError } = await supabase.from("app_versions")
    .select("version, html, css, js")
    .eq("app_id", appId).eq("version", app.published_version).maybeSingle();
  const runtime = getIsolatedRuntimeOrigin();

  return (
    <main className="shell catalogue-shell">
      <nav className="nav"><Link className="brand" href="/">AppBlox</Link><Link href="/apps">← App catalogue</Link></nav>
      <section className="catalogue-hero" style={{ paddingBottom: 20 }}>
        <p className="eyebrow">INSTALLED APP · VERSION {app.published_version}</p>
        <h1>{app.name}</h1>
        <p className="intro">{app.description || "A published AppBlox app."}</p>
      </section>
      {!runtime.ok ? (
        <section className="runtime-unavailable" role="status">
          <h2>App launch is temporarily unavailable</h2>
          <p>{runtime.reason} App source is not executed on the AppBlox site.</p>
        </section>
      ) : versionError || !version ? (
        <section className="runtime-unavailable" role="status">
          <h2>No published build is available</h2>
          <p>This app does not yet have an immutable version matching its published version. Contact the creator or try again after a release.</p>
        </section>
      ) : (
        <AppRuntimeFrame
          appId={app.id}
          version={version.version}
          html={createRuntimeDocument({ html: version.html, css: version.css, js: version.js })}
          runtimeOrigin={runtime.origin}
        />
      )}
      <footer>App source runs only on the separately hosted runtime. Vault, storage, and other data permissions remain separate.</footer>
    </main>
  );
}
