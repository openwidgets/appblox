"use client";

import { useCallback, useEffect, useState } from "react";

type Version = { version: number; created_at: string };
type Approval = { version: number; reviewed_by: string; reviewed_at: string; review_note: string };
type ReleaseEvent = { version: number; event_type: string; created_at: string };
type State = {
  app: { id: string; name: string; status: string; visibility: string; version: number; published_version: number | null; pending_version: number | null };
  versions: Version[]; approvals: Approval[]; events: ReleaseEvent[];
  canPublish: boolean; runtimeMessage: string;
};

export default function CreatorPublicationPanel({ appId }: { appId: string }) {
  const [state, setState] = useState<State | null>(null);
  const [version, setVersion] = useState("");
  const [security, setSecurity] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [rights, setRights] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Loading release history…");

  const load = useCallback(async () => {
    const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/publication`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Could not load release history.");
    const next = body as State;
    setState(next);
    setVersion((current) => current || String(next.app.version));
    setMessage("Release history loaded.");
  }, [appId]);

  useEffect(() => { void load().catch((error) => setMessage(error instanceof Error ? error.message : "Could not load release history.")); }, [load]);

  async function act(action: "submit" | "approve" | "publish" | "rollback", targetVersion = Number(version)) {
    if (busy || !Number.isSafeInteger(targetVersion) || targetVersion < 1) return;
    setBusy(true); setMessage("Applying release action…");
    try {
      const payload = action === "approve"
        ? { action, version: targetVersion, securityReviewed: security, privacyReviewed: privacy, contentRightsConfirmed: rights, reviewNote: note }
        : { action, version: targetVersion };
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/publication`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Release action failed.");
      if (action === "submit") { setSecurity(false); setPrivacy(false); setRights(false); setNote(""); }
      await load();
      setMessage(`${action[0].toUpperCase() + action.slice(1)} completed for v${targetVersion}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Release action failed.");
    } finally { setBusy(false); }
  }

  const approvedVersions = new Set((state?.approvals ?? []).map((item) => item.version));
  const isReview = state?.app.pending_version !== null && state?.app.pending_version !== undefined;
  const selectedVersionExists = !!state?.versions.some((item) => item.version === Number(version));
  return (
    <section style={{ margin: "20px 0", padding: 20, border: "1px solid #39334f", borderRadius: 14, background: "#151220" }}>
      <p className="eyebrow">RELEASE CONTROL</p>
      <h2 style={{ marginTop: 0 }}>Publish & version rollback</h2>
      {state ? <>
        <p>App status: <strong>{state.app.status}</strong> · Latest snapshot: v{state.app.version} · Published: {state.app.published_version ? `v${state.app.published_version}` : "none"} · Pending review: {state.app.pending_version ? `v${state.app.pending_version}` : "none"}</p>
        {!state.canPublish ? <p role="alert">{state.runtimeMessage} Publishing is disabled until the separate runtime host is configured.</p> : null}
        <label htmlFor="release-version">Immutable version</label>
        <select id="release-version" value={version} onChange={(event) => setVersion(event.target.value)} style={{ display: "block", width: "100%", margin: "8px 0 14px" }}>
          {state.versions.map((item) => <option key={item.version} value={item.version}>v{item.version} · {new Date(item.created_at).toLocaleString()}{approvedVersions.has(item.version) ? " · reviewed" : ""}</option>)}
        </select>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" disabled={busy || !state.canPublish || !selectedVersionExists} onClick={() => void act("submit")}>Submit / replace pending candidate</button>
          {isReview ? <button type="button" disabled={busy || !state.canPublish || !selectedVersionExists || Number(version) !== state.app.pending_version || !approvedVersions.has(Number(version))} onClick={() => void act("publish")}>Publish reviewed version</button> : null}
        </div>
        {isReview ? <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid #39334f" }}>
          <h3>Creator release review attestation</h3>
          <p style={{ fontSize: 13, color: "#bdb6d5" }}>This is a creator self-review, not an independent AppBlox moderation or security audit. Confirm each item before approving.</p>
          <label style={{ display: "block", margin: "8px 0" }}><input type="checkbox" checked={security} onChange={(event) => setSecurity(event.target.checked)} /> I reviewed the app's security behavior and permissions.</label>
          <label style={{ display: "block", margin: "8px 0" }}><input type="checkbox" checked={privacy} onChange={(event) => setPrivacy(event.target.checked)} /> I reviewed privacy, data handling, and external processing disclosures.</label>
          <label style={{ display: "block", margin: "8px 0" }}><input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} /> I have rights to all included code, media, and content.</label>
          <label htmlFor="release-note" style={{ display: "block", marginTop: 10 }}>Review note (optional)</label>
          <textarea id="release-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={2} style={{ width: "100%", margin: "6px 0 10px" }} />
          <button type="button" disabled={busy || !security || !privacy || !rights || !selectedVersionExists || Number(version) !== state.app.pending_version} onClick={() => void act("approve")}>Record review attestation</button>
        </div> : null}
        {state.app.status === "published" ? <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid #39334f" }}>
          <h3>Rollback</h3><p style={{ fontSize: 13, color: "#bdb6d5" }}>Rollback switches the public pointer to a previously reviewed immutable version. It does not edit or delete snapshots.</p>
          <button type="button" disabled={busy || !state.canPublish || !selectedVersionExists || !approvedVersions.has(Number(version)) || Number(version) === state.app.published_version} onClick={() => void act("rollback")}>Roll back to selected reviewed version</button>
        </div> : null}
        <h3 style={{ marginTop: 20 }}>Release history</h3>
        <ol>{state.events.map((event, index) => <li key={index}>v{event.version} · {event.event_type} · {new Date(event.created_at).toLocaleString()}</li>)}</ol>
      </> : null}
      <p role="status" style={{ fontSize: 13, color: "#bdb6d5" }}>{busy ? "Working…" : message}</p>
    </section>
  );
}
