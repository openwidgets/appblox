"use client";

import { useEffect, useState, type FormEvent } from "react";

type Policy = {
  enabled: boolean;
  daily_requests_per_user: number;
  max_output_tokens: number;
  updated_at: string | null;
};

export default function AppAiPolicyPanel({ appId }: { appId: string }) {
  const [policy, setPolicy] = useState<Policy>({
    enabled: false, daily_requests_per_user: 10, max_output_tokens: 1024, updated_at: null,
  });
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch(`/api/creator/apps/${encodeURIComponent(appId)}/ai-policy`, {
      credentials: "same-origin", cache: "no-store",
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load AI settings.");
      return body.policy as Policy;
    }).then((value) => {
      if (!active) return;
      setPolicy(value);
      setLoaded(true);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not load AI settings.");
    });
    return () => { active = false; };
  }, [appId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !loaded) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/creator/apps/${encodeURIComponent(appId)}/ai-policy`, {
        method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: policy.enabled,
          dailyRequestsPerUser: policy.daily_requests_per_user,
          maxOutputTokens: policy.max_output_tokens,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save AI settings.");
      setNotice("AI access settings saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save AI settings.");
    } finally { setBusy(false); }
  }

  return (
    <details className="ai-policy-panel">
      <summary>AI access settings</summary>
      <form onSubmit={save}>
        <p>Choose whether installed users may use AppBlox-managed AI in this app. This does not grant access to private user data.</p>
        <label className="ai-policy-toggle">
          <input type="checkbox" checked={policy.enabled}
            onChange={(event) => setPolicy((current) => ({ ...current, enabled: event.target.checked }))} disabled={!loaded || busy} />
          Enable AI for this app
        </label>
        <label>Daily requests per user
          <input type="number" min={1} max={100} step={1} value={policy.daily_requests_per_user}
            onChange={(event) => setPolicy((current) => ({ ...current, daily_requests_per_user: Number(event.target.value) }))}
            disabled={!loaded || busy} required />
        </label>
        <label>Maximum output tokens per request
          <input type="number" min={1} max={2048} step={1} value={policy.max_output_tokens}
            onChange={(event) => setPolicy((current) => ({ ...current, max_output_tokens: Number(event.target.value) }))}
            disabled={!loaded || busy} required />
        </label>
        <button type="submit" disabled={!loaded || busy}>{busy ? "Saving…" : "Save AI settings"}</button>
        {!loaded && !error ? <span role="status">Loading settings…</span> : null}
        {error ? <span className="form-message error" role="alert">{error}</span> : null}
        {notice ? <span className="form-message success" role="status">{notice}</span> : null}
      </form>
    </details>
  );
}
