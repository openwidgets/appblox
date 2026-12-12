"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import AppAiPolicyPanel from "@/components/AppAiPolicyPanel";

type Workspace = { id: string; name: string; slug: string; status: string };
type CreatorApp = {
  id: string; tenant_id: string; name: string; slug: string;
  description: string; visibility: string; status: string; version: number; canManageAi: boolean;
};

export default function CreatorWorkspace({
  workspaces,
  apps,
}: {
  workspaces: Workspace[];
  apps: CreatorApp[];
}) {
  const router = useRouter();
  const [workspaceName, setWorkspaceName] = useState("");
  const [appName, setAppName] = useState("");
  const [description, setDescription] = useState("");
  const [tenantId, setTenantId] = useState(workspaces[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>, endpoint: string, body: unknown) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Something went wrong.");
      setNotice(endpoint.endsWith("/workspaces") ? "Workspace created." : "Private app draft created.");
      if (endpoint.endsWith("/workspaces")) setWorkspaceName("");
      else { setAppName(""); setDescription(""); }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="creator-area">
      <div className="creator-heading">
        <div><p className="eyebrow">YOUR CREATOR ACCOUNT</p><h2>Workspaces & apps</h2></div>
        <span className="status-pill">Private by default</span>
      </div>
      {error && <p className="form-message error" role="alert">{error}</p>}
      {notice && <p className="form-message success" role="status">{notice}</p>}
      <div className="creator-columns">
        <form className="creator-card" onSubmit={(event) => submit(event, "/api/creator/workspaces", { name: workspaceName })}>
          <span className="card-kicker">01 / WORKSPACE</span>
          <h3>Create a creator workspace</h3>
          <p>A workspace is your isolated creator tenant. You become its owner.</p>
          <label htmlFor="workspace-name">Workspace name</label>
          <input id="workspace-name" value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} minLength={2} maxLength={80} required placeholder="e.g. Northstar Labs" />
          <button disabled={busy} type="submit">{busy ? "Working…" : "Create workspace"}</button>
        </form>
        <form className="creator-card" onSubmit={(event) => submit(event, "/api/creator/apps", { tenantId, name: appName, description })}>
          <span className="card-kicker">02 / APP DRAFT</span>
          <h3>Start a new app</h3>
          <p>New apps begin as private drafts. Publishing is a separate reviewed step.</p>
          <label htmlFor="app-workspace">Creator workspace</label>
          <select id="app-workspace" value={tenantId} onChange={(event) => setTenantId(event.target.value)} required disabled={!workspaces.length}>
            {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
          </select>
          <label htmlFor="app-name">App name</label>
          <input id="app-name" value={appName} onChange={(event) => setAppName(event.target.value)} minLength={2} maxLength={80} required placeholder="e.g. Project Atlas" />
          <label htmlFor="app-description">What does it do? <span>(optional)</span></label>
          <textarea id="app-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} rows={3} placeholder="A short description of your app" />
          <button disabled={busy || !workspaces.length} type="submit">{busy ? "Working…" : "Create private draft"}</button>
          {!workspaces.length && <small>Create a workspace first to start an app.</small>}
        </form>
      </div>
      <div className="app-list">
        <div className="list-heading"><h3>Your apps</h3><span>{apps.length} total</span></div>
        {apps.length ? apps.map((app) => (
          <article className="app-row" key={app.id}>
            <div><strong>{app.name}</strong><p>{app.description || "No description yet"} · /{app.slug}</p></div>
            <div className="app-meta"><span>{app.status}</span><span>v{app.version}</span>{app.status === "draft" || app.status === "review" || app.status === "published" ? <a href={`/studio/apps/${app.id}`}>Open editor →</a> : null}<a href={`/studio/apps/${app.id}/releases`}>Manage releases →</a></div>
            {app.canManageAi ? <AppAiPolicyPanel appId={app.id} /> : null}
          </article>
        )) : <p className="empty-state">Your workspace is ready for its first app.</p>}
      </div>
    </section>
  );
}
