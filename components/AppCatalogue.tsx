"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type PublicApp = { id: string; name: string; slug: string; description: string; version: number };
export default function AppCatalogue({ apps, installedIds }: { apps: PublicApp[]; installedIds: string[] }) {
  const router = useRouter();
  const [installed, setInstalled] = useState(() => new Set(installedIds));
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function changeInstallation(appId: string) {
    if (busyId) return;
    const isInstalled = installed.has(appId);
    setBusyId(appId); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/apps/${encodeURIComponent(appId)}/install`, {
        method: isInstalled ? "DELETE" : "POST",
        credentials: "same-origin", cache: "no-store",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not update app installation.");
      setInstalled((current) => {
        const next = new Set(current);
        if (isInstalled) next.delete(appId); else next.add(appId);
        return next;
      });
      setNotice(isInstalled ? "App uninstalled. New AI requests will be denied." : "App installed. AI features are available only if the creator has enabled them.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update app installation.");
    } finally { setBusyId(""); }
  }

  return (
    <section>
      {notice ? <p className="catalogue-notice" role="status">{notice}</p> : null}
      {error ? <p className="form-message error" role="alert">{error}</p> : null}
      {apps.length ? (
        <div className="catalogue-grid">
          {apps.map((app) => {
            const isInstalled = installed.has(app.id);
            return (
              <article className="catalogue-card" key={app.id}>
                <small>PUBLIC APP · VERSION {app.version}</small>
                <h2>{app.name}</h2>
                <p>{app.description || "No description has been added yet."}</p>
                {isInstalled ? <span className="installed">Installed in your AppBlox account</span> : null}
                {isInstalled ? <a className="app-open-link" href={`/apps/${encodeURIComponent(app.id)}`}>Open app</a> : null}
                <button type="button" onClick={() => void changeInstallation(app.id)} disabled={!!busyId}>
                  {busyId === app.id ? "Working…" : isInstalled ? "Uninstall app" : "Install app"}
                </button>
              </article>
            );
          })}
        </div>
      ) : <p className="empty-state">No public apps are available yet. Creators can publish apps after the publishing workflow is enabled.</p>}
    </section>
  );
}
