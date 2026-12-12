"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppRuntimeFrame from "@/components/AppRuntimeFrame";

type Draft = { html: string; css: string; js: string };
type Version = { version: number; created_at: string };
type ReleaseEvent = { version: number; event_type: string; created_at: string; actor_id: string };
type Props = { appId: string; appName: string; runtimeOrigin: string };

const initial: Draft = {
  html: "<main><h1>Your app starts here</h1><p>Edit this HTML to begin.</p></main>",
  css: "body { font-family: system-ui; padding: 2rem; }",
  js: "",
};

export default function CreatorAppEditor({ appId, appName, runtimeOrigin }: Props) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [versions, setVersions] = useState<Version[]>([]);
  const [releases, setReleases] = useState<ReleaseEvent[]>([]);
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [releaseNotice, setReleaseNotice] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [rollbackVersion, setRollbackVersion] = useState("");
  const [rollbackReason, setRollbackReason] = useState("");
  const [tab, setTab] = useState<keyof Draft>("html");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Loading creator workspace…");
  const [revision, setRevision] = useState(0);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiResult, setAiResult] = useState("");
  const [aiResultTab, setAiResultTab] = useState<keyof Draft>("html");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [aiClassification, setAiClassification] = useState<"general" | "personal" | "sensitive">("general");
  const [aiNotice, setAiNotice] = useState("");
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
        return body as { draft: Draft; versions: Version[]; releases?: ReleaseEvent[] };
      })
      .then((body) => {
        if (!active) return;
        setDraft(body.draft);
        setVersions(body.versions);
        setReleases(body.releases ?? []);
        setRollbackVersion(String(body.versions.find((item) => item.version > 0)?.version ?? ""));
        setLoaded(true);
        setMessage("Creator workspace loaded.");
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


  async function submitForReview() {
    setReleaseBusy(true); setReleaseNotice("Submitting immutable version for review…");
    try {
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/release/submit`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not submit release.");
      setReleaseNotice("Release submitted. A different workspace owner or admin must review and publish it.");
      const refreshed = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/draft`, { cache: "no-store" }).then((res) => res.json());
      setReleases(refreshed.releases ?? []);
    } catch (error) {
      setReleaseNotice(error instanceof Error ? error.message : "Could not submit release.");
    } finally { setReleaseBusy(false); }
  }

  async function publishReviewedRelease() {
    setReleaseBusy(true); setReleaseNotice("Publishing reviewed release…");
    try {
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/release/publish`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes: reviewNotes }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not publish release.");
      setReleaseNotice(`Version ${body.version} is now published.`);
      window.location.reload();
    } catch (error) {
      setReleaseNotice(error instanceof Error ? error.message : "Could not publish release.");
    } finally { setReleaseBusy(false); }
  }


  async function rejectRelease() {
    if (reviewNotes.trim().length < 8) {
      setReleaseNotice("Add at least 8 characters of review feedback before rejecting.");
      return;
    }
    setReleaseBusy(true); setReleaseNotice("Rejecting pending release…");
    try {
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/release/reject`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes: reviewNotes }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not reject release.");
      setReleaseNotice("Release rejected. The creator can submit a revised immutable version.");
      const refreshed = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/draft`, { cache: "no-store" }).then((res) => res.json());
      setReleases(refreshed.releases ?? []);
    } catch (error) {
      setReleaseNotice(error instanceof Error ? error.message : "Could not reject release.");
    } finally { setReleaseBusy(false); }
  }

  async function rollbackRelease() {
    if (!rollbackVersion || !rollbackReason.trim()) return;
    setReleaseBusy(true); setReleaseNotice("Rolling back published version…");
    try {
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/release/rollback`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: Number(rollbackVersion), reason: rollbackReason }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Rollback failed.");
      setReleaseNotice(`App rolled back to version ${body.version}.`);
      window.location.reload();
    } catch (error) {
      setReleaseNotice(error instanceof Error ? error.message : "Rollback failed.");
    } finally { setReleaseBusy(false); }
  }

  async function generateWithAi() {
    if (!aiPrompt.trim() || !aiConsent || aiBusy) return;
    setAiBusy(true);
    setAiNotice("Sending a washed prompt to the selected AI provider…");
    setAiResult("");
    try {
      const response = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId,
          payerSource: "appblox",
          externalProcessingConsent: aiConsent,
          dataClassification: aiClassification,
          messages: [{ role: "user", content: `Generate source code for the ${tab.toUpperCase()} file only. Return code only, without Markdown fences. Task: ${aiPrompt.trim()}` }],
          maxOutputTokens: 1024,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "AI request failed.");
      if (typeof body.text !== "string") throw new Error("The AI response was empty.");
      setAiResult(body.text);
      setAiResultTab(tab);
      const redactions = typeof body.privacy?.totalRedactions === "number" ? body.privacy.totalRedactions : 0;
      setAiNotice(`Response ready. ${redactions} pattern(s) redacted before provider dispatch. Review before inserting.`);
    } catch (error) {
      setAiNotice(error instanceof Error ? error.message : "AI request failed.");
    } finally {
      setAiBusy(false);
    }
  }

  function insertAiResult() {
    if (!aiResult) return;
    setDraft((current) => ({
      ...current,
      [aiResultTab]: `${current[aiResultTab]}${current[aiResultTab].endsWith("\n") || !current[aiResultTab] ? "" : "\n"}\n${aiResult}`,
    }));
    setRevision((value) => value + 1);
    setAiNotice(`AI result inserted into ${aiResultTab.toUpperCase()}. Review the preview and save when ready.`);
    setAiResult("");
  }

  const editorValue = draft[tab];
  return (
    <section style={{ padding: "28px 0 48px" }}>
      <p className="eyebrow">PRIVATE APP EDITOR</p>
      <h1 style={{ marginBottom: 8 }}>{appName}</h1>
      <p className="intro">Drafts and immutable snapshots are separate from the public release. Publishing requires a distinct owner/admin reviewer.</p>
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
          <section style={{ margin: "18px 0", padding: 14, border: "1px solid #39334f", borderRadius: 12, background: "#151220" }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>AppBlox AI assistant</h2>
            <p style={{ fontSize: 12, color: "#bdb6d5" }}>Generates a suggestion for the selected {tab.toUpperCase()} file. Results are not inserted or executed until you review and choose Insert.</p>
            <label style={{ display: "block", fontSize: 12, marginBottom: 6 }}>Payer source</label>
            <select aria-label="AI payer source" defaultValue="appblox" disabled style={{ width: "100%", marginBottom: 10 }}>
              <option value="appblox">AppBlox-managed AI</option>
              <option value="user_byok" disabled>User BYOK — not connected</option>
              <option value="creator_byok" disabled>Creator BYOK — not connected</option>
            </select>
            <label style={{ display: "block", fontSize: 12, marginBottom: 6 }}>Data classification</label>
            <select aria-label="AI data classification" value={aiClassification} onChange={(event) => setAiClassification(event.target.value as typeof aiClassification)} style={{ width: "100%", marginBottom: 10 }}>
              <option value="general">General</option>
              <option value="personal">Personal — best-effort pattern redaction only</option>
              <option value="sensitive">Sensitive — blocked by gateway</option>
            </select>
            <textarea value={aiPrompt} onChange={(event) => setAiPrompt(event.target.value)} maxLength={10000} rows={3} placeholder={`Describe what you want the ${tab.toUpperCase()} code to do…`} style={{ width: "100%", padding: 10, borderRadius: 8, background: "#100e19", color: "#f1edff", border: "1px solid #39334f" }} />
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12, margin: "10px 0", color: "#c7c0dc" }}>
              <input type="checkbox" checked={aiConsent} onChange={(event) => setAiConsent(event.target.checked)} />
              I agree to send this prompt to the configured external AI provider. It may process the data under its own terms. Pattern redaction is not anonymisation.
            </label>
            <button type="button" onClick={() => void generateWithAi()} disabled={!loaded || aiBusy || !aiPrompt.trim() || !aiConsent}> {aiBusy ? "Generating…" : "Generate suggestion"} </button>
            {aiNotice ? <p role="status" style={{ fontSize: 12, color: "#c7c0dc" }}>{aiNotice}</p> : null}
            {aiResult ? (
              <div style={{ marginTop: 12 }}>
                <pre style={{ maxHeight: 240, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: 12, borderRadius: 8, background: "#0d0b14", color: "#e9e3ff", fontSize: 12 }}>{aiResult}</pre>
                <button type="button" onClick={insertAiResult}>Insert into {aiResultTab.toUpperCase()} after review</button>
              </div>
            ) : null}
          </section>
          <h2 style={{ fontSize: 16 }}>Version history</h2>
          <ol style={{ color: "#c7c0dc", fontSize: 13 }}>
            {versions.map((item) => <li key={item.version}>v{item.version} · {new Date(item.created_at).toLocaleString()}</li>)}
          </ol>
          <section style={{ margin: "18px 0", padding: 14, border: "1px solid #39334f", borderRadius: 12, background: "#151220" }}>
            <h2 style={{ fontSize: 16, marginTop: 0 }}>Release workflow</h2>
            <p style={{ fontSize: 12, color: "#bdb6d5" }}>Save your draft, create a version snapshot, then submit that immutable version. A different workspace owner/admin must approve and publish it. Publishing is disabled until the separate runtime host is configured.</p>
            <button type="button" onClick={() => void submitForReview()} disabled={!loaded || busy || releaseBusy || versions.length === 0}>Submit latest version for review</button>
            <label style={{ display: "block", fontSize: 12, margin: "12px 0 6px" }}>Reviewer notes (optional)</label>
            <textarea value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} maxLength={2000} rows={2} style={{ width: "100%", padding: 10, borderRadius: 8, background: "#100e19", color: "#f1edff", border: "1px solid #39334f" }} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <button type="button" onClick={() => void publishReviewedRelease()} disabled={releaseBusy || !runtimeOrigin}>Approve and publish pending release</button>
              <button type="button" onClick={() => void rejectRelease()} disabled={releaseBusy || reviewNotes.trim().length < 8}>Reject with feedback</button>
            </div>
            {versions.length > 1 ? (
              <>
                <label style={{ display: "block", fontSize: 12, margin: "14px 0 6px" }}>Rollback target version</label>
                <select value={rollbackVersion} onChange={(event) => setRollbackVersion(event.target.value)} style={{ width: "100%", marginBottom: 8 }}>
                  {versions.map((item) => <option key={item.version} value={item.version}>Version {item.version}</option>)}
                </select>
                <textarea value={rollbackReason} onChange={(event) => setRollbackReason(event.target.value)} maxLength={1000} rows={2} placeholder="Explain why this rollback is needed (at least 8 characters)." style={{ width: "100%", padding: 10, borderRadius: 8, background: "#100e19", color: "#f1edff", border: "1px solid #39334f" }} />
                <button type="button" onClick={() => void rollbackRelease()} disabled={releaseBusy || !rollbackReason.trim() || !runtimeOrigin}>Rollback published app</button>
              </>
            ) : null}
            {releaseNotice ? <p role="status" style={{ fontSize: 12, color: "#c7c0dc" }}>{releaseNotice}</p> : null}
            <h3 style={{ fontSize: 14 }}>Release audit history</h3>
            <ol style={{ color: "#c7c0dc", fontSize: 12 }}>
              {releases.map((event, index) => <li key={`${event.event_type}-${event.version}-${event.created_at}-${index}`}>v{event.version} · {event.event_type.replace("_", " ")} · {new Date(event.created_at).toLocaleString()}</li>)}
            </ol>
          </section>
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
