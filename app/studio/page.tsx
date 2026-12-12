import { redirect } from "next/navigation";
import CreatorWorkspace from "@/components/CreatorWorkspace";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Workspace = { id: string; name: string; slug: string; status: string };
type CreatorApp = {
  id: string; tenant_id: string; name: string; slug: string;
  description: string; visibility: string; status: string; version: number; canManageAi: boolean;
};

export default async function StudioPage() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspaceRows } = await supabase
    .from("creator_tenants")
    .select("id, name, slug, status")
    .order("created_at", { ascending: false });
  const workspaces = (workspaceRows ?? []) as Workspace[];
  const tenantIds = workspaces.map((workspace) => workspace.id);

  let apps: CreatorApp[] = [];
  if (tenantIds.length) {
    const { data: appRows } = await supabase
      .from("apps")
      .select("id, tenant_id, name, slug, description, visibility, status, version")
      .in("tenant_id", tenantIds)
      .order("created_at", { ascending: false });
    const { data: adminMemberships } = await supabase.from("tenant_members")
      .select("tenant_id").eq("user_id", user.id).in("role", ["owner", "admin"]);
    const manageableTenantIds = new Set((adminMemberships ?? []).map((membership) => membership.tenant_id));
    apps = (appRows ?? []).map((app) => ({
      ...app, canManageAi: manageableTenantIds.has(app.tenant_id),
    })) as CreatorApp[];
  }

  return (
    <main className="shell studio-shell">
      <nav className="nav"><a className="brand" href="/">AppBlox</a><span>Creator workspace · {user.email ?? "Signed in"}</span></nav>
      <section className="studio-hero">
        <p className="eyebrow">PRIVATE CREATOR WORKSPACE</p>
        <h1>Make something<br /><em>people can use.</em></h1>
        <p className="intro">Create an isolated workspace, start private app drafts, and build toward a reviewed publishing flow.</p>
      </section>
      <CreatorWorkspace workspaces={workspaces} apps={apps} />
      <footer>AppBlox Creator Studio · Drafts are private until explicitly reviewed and published.</footer>
    </main>
  );
}
