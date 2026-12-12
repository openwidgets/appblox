"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppRuntimeFrame from "@/components/AppRuntimeFrame";

type Draft = { html: string; css: string; js: string };
type Version = { version: number; created_at: string };
type Props = { appId: string; appName: string; runtimeOrigin: string };

const initial: Draft = {
  html: "<main><h1>Your app starts here</h1><p>Edit this HTML to begin.</p></main>",
  css: "body { font-family: system-ui; padding: 2rem; }",
  js: "",
};

export default function CreatorAppEditor({ appId, appName, runtimeOrigin }: Props) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [versions, setVersions] = useState<Version[]>([]);
  const [tab, setTab] = useState<keyof Draft>("html");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Loading private draft…");
  const [revision, setRevision] = useState(0);
  const previewHtml = useMemo(() => {
    const escapedCss = draft.css.replace(/<\/style/gi, "<\\/style");
    const escapedJs = draft.js.replace(/<\/script/gi, "<\\/script");
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${escapedCss}</style></head><body>${draft.html}<script>${escapedJs}</script></body></html>`;
  }, [draft]);

  useEffect(() => {
    let active = true;
    void fetch(`/api/creator/apps/${encodeURIComponent(appId)}/draft`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load draft.");
        return body as { draft: Draft; versions: Version[] };
      })
      .then((body) => {
        if (!active) return;
        setDraft(body.draft);
        setVersions(body.versions);
        setLoaded(true);
        setMessage("Private draft loaded.");
      })
      .catch((error) => { if (active) setMessage(error instanceof Error ? error.message : "Could not load draft."); });
    return () => { active = false; };
  }, [appId]);

  const saveDraft = useCallback(async () => {
    setBusy(true); setMessage("Saving draft…");
    try {
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/draft`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Draft save failed.");
      setMessage("Draft saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Draft save failed.");
    } finally { setBusy(false); }
  }, [appId, draft]);

  async function createVersion() {
    setBusy(true); setMessage("Creating immutable version…");
    try {
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/draft`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Version creation failed.");
      setVersions((current) => [{ version: body.version, created_at: new Date().toISOString() }, ...current]);
      setMessage(`Version ${body.version} created.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Version creation failed.");
    } finally { setBusy(false); }
  }

  const editorValue = draft[tab];
  return (
    <section style={{ padding: "28px 0 48px" }}>
      <p className="eyebrow">PRIVATE APP EDITOR</p>
      <h1 style={{ marginBottom: 8 }}>{appName}</h1>
      <p className="intro">Changes remain private until a separate reviewed publishing flow is implemented.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "20px 0" }}>
        <button type="button" onClick={() => void saveDraft()} disabled={!loaded || busy}>Save draft</button>
        <button type="button" onClick={() => void createVersion()} disabled={!loaded || busy}>Create version snapshot</button>
        <span role="status" style={{ fontSize: 13, color: "#bdb6d5" }}>{message}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 16 }}>
        <section style={{ minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            {(["html", "css", "js"] as const).map((name) => (
              <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name.toUpperCase()}</button>
            ))}
          </div>
          <textarea
            aria-label={`${tab.toUpperCase()} editor`}
            spellCheck={false}
            value={editorValue}
            onChange={(event) => { setDraft((current) => ({ ...current, [tab]: event.target.value })); setRevision((value) => value + 1); }}
            style={{ width: "100%", minHeight: 480, resize: "vertical", padding: 16, borderRadius: 12, border: "1px solid #39334f", background: "#100e19", color: "#f1edff", fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: 13, lineHeight: 1.55 }}
          />
          <p style={{ fontSize: 12, color: "#a9a1c0" }}>Revision {revision} · HTML, CSS and JavaScript are stored as private source. Avoid putting secrets in app code.</p>
          <h2 style={{ fontSize: 16 }}>Version history</h2>
          <ol style={{ color: "#c7c0dc", fontSize: 13 }}>
            {versions.map((item) => <li key={item.version}>v{item.version} · {new Date(item.created_at).toLocaleString()}</li>)}
          </ol>
        </section>
        <section style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: 16, margin: "0 0 8px" }}>Live preview</h2>
          {runtimeOrigin ? (
            <AppRuntimeFrame appId={appId} version={0} html={previewHtml} runtimeOrigin={runtimeOrigin} />
          ) : (
            <div style={{ minHeight: 260, padding: 20, border: "1px dashed #554c70", borderRadius: 12, color: "#c7c0dc" }}>
              Preview is disabled until a separately hosted HTTPS runtime origin is configured. Source editing and private draft saving are available.
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
