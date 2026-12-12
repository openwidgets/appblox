"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  appId: string;
  version: number;
  html: string;
  runtimeOrigin: string;
};

type RuntimeStatus = "connecting" | "ready" | "error";
type StorageAction = "read" | "write";
type StorageRequest = {
  requestId: string;
  operation: "get" | "put" | "delete";
  key: string;
  ciphertext?: string;
  nonce?: string;
  algorithm?: "AES-256-GCM";
  keyVersion?: string;
};

function makeNonce() {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function requiredAction(request: StorageRequest): StorageAction {
  return request.operation === "get" ? "read" : "write";
}

function isStorageRequest(value: unknown): value is StorageRequest {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  if (typeof data.requestId !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(data.requestId)) return false;
  if (typeof data.key !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(data.key)) return false;
  if (data.operation === "get" || data.operation === "delete") return true;
  return data.operation === "put" &&
    typeof data.ciphertext === "string" && data.ciphertext.length <= 90000 &&
    typeof data.nonce === "string" && data.nonce.length <= 128 &&
    data.algorithm === "AES-256-GCM" &&
    typeof data.keyVersion === "string" && data.keyVersion.length >= 1 && data.keyVersion.length <= 64;
}

async function executeStorageRequest(appId: string, request: StorageRequest) {
  const base = `/api/apps/${encodeURIComponent(appId)}/storage`;
  let response: Response;
  if (request.operation === "get") {
    response = await fetch(`${base}?key=${encodeURIComponent(request.key)}`, {
      method: "GET", credentials: "same-origin", cache: "no-store"
    });
  } else if (request.operation === "delete") {
    response = await fetch(`${base}?key=${encodeURIComponent(request.key)}`, {
      method: "DELETE", credentials: "same-origin", cache: "no-store"
    });
  } else {
    response = await fetch(base, {
      method: "PUT",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: request.key,
        ciphertext: request.ciphertext,
        nonce: request.nonce,
        algorithm: request.algorithm,
        keyVersion: request.keyVersion
      })
    });
  }
  const body = await response.json().catch(() => ({})) as { error?: string; records?: unknown[]; saved?: boolean; deleted?: boolean; updatedAt?: string };
  if (!response.ok) throw new Error(body.error || "App storage request failed.");
  if (request.operation === "get") return { records: body.records ?? [] };
  return request.operation === "put"
    ? { saved: body.saved === true, updatedAt: body.updatedAt ?? null }
    : { deleted: body.deleted === true };
}

export default function AppRuntimeFrame({ appId, version, html, runtimeOrigin }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const frameLoadedRef = useRef(false);
  const bootstrapRef = useRef<(() => void) | null>(null);
  const identityRef = useRef("");
  const htmlRef = useRef(html);
  const renderedHtmlRef = useRef("");
  htmlRef.current = html;
  const identity = `${appId}:${version}:${runtimeOrigin}`;
  if (identityRef.current !== identity) {
    identityRef.current = identity;
    frameLoadedRef.current = false;
    renderedHtmlRef.current = "";
  }
  const portRef = useRef<MessagePort | null>(null);
  const nonceRef = useRef("");
  const grantedActionsRef = useRef<Set<StorageAction>>(new Set());
  const pendingRef = useRef<StorageRequest | null>(null);
  const [status, setStatus] = useState<RuntimeStatus>("connecting");
  const [error, setError] = useState("");
  const [pendingRequest, setPendingRequest] = useState<StorageRequest | null>(null);
  const [grantIds, setGrantIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  function respond(request: StorageRequest, ok: boolean, result?: unknown, message?: string) {
    portRef.current?.postMessage({
      type: "APPBLOX_STORAGE_RESULT",
      appId,
      version,
      nonce: nonceRef.current,
      requestId: request.requestId,
      ok,
      result,
      error: message
    });
  }

  async function runRequest(request: StorageRequest) {
    try {
      const result = await executeStorageRequest(appId, request);
      respond(request, true, result);
    } catch (cause) {
      respond(request, false, undefined, cause instanceof Error ? cause.message : "Storage request failed.");
    }
  }

  useEffect(() => {
    let active = true;
    grantedActionsRef.current.clear();
    setGrantIds([]);
    void fetch(`/api/apps/${encodeURIComponent(appId)}/storage/consent`, {
      method: "GET", credentials: "same-origin", cache: "no-store"
    }).then(async (response) => {
      if (!response.ok) return null;
      return await response.json() as { grants?: Array<{ grant_id: string; actions: string[] }> };
    }).then((body) => {
      if (!active || !body?.grants) return;
      const ids = body.grants.map((grant) => grant.grant_id).filter((id) => typeof id === "string");
      const actions = body.grants.flatMap((grant) => grant.actions).filter((action): action is StorageAction => action === "read" || action === "write");
      actions.forEach((action) => grantedActionsRef.current.add(action));
      setGrantIds((current) => Array.from(new Set([...current, ...ids])));
    }).catch(() => {
      // The storage API still enforces consent server-side; failure to preload only
      // means the app will ask the user again before attempting an operation.
    });
    return () => { active = false; };
  }, [appId]);

  useEffect(() => {
    let runtimeUrl: URL;
    try {
      runtimeUrl = new URL(runtimeOrigin);
      if (runtimeUrl.origin !== runtimeOrigin || (runtimeUrl.protocol !== "https:" && runtimeUrl.hostname !== "localhost")) {
        throw new Error("The runtime origin must be an exact HTTPS origin.");
      }
    } catch {
      setStatus("error");
      setError("The isolated runtime origin is not configured correctly.");
      return;
    }

    const frame = frameRef.current;
    if (!frame) return;
    const nonce = makeNonce();
    nonceRef.current = nonce;
    const channel = new MessageChannel();
    let finished = false;
    let initSent = false;

    const timeout = window.setTimeout(() => {
      if (!finished) {
        finished = true;
        channel.port1.close();
        setStatus("error");
        setError("The isolated runtime did not complete its secure handshake.");
      }
    }, 10000);

    channel.port1.onmessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.appId !== appId || data.version !== version || data.nonce !== nonce) {
        finished = true;
        window.clearTimeout(timeout);
        channel.port1.close();
        setStatus("error");
        setError("The runtime returned an invalid or stale bridge message.");
        return;
      }
      if (data.type === "APPBLOX_RUNTIME_READY" && !finished) {
        renderedHtmlRef.current = htmlRef.current;
        channel.port1.postMessage({ type: "APPBLOX_RENDER", appId, version, nonce, html: htmlRef.current });
      } else if (data.type === "APPBLOX_RENDERED") {
        if (!finished) {
          finished = true;
          window.clearTimeout(timeout);
          setStatus("ready");
        }
      } else if (data.type === "APPBLOX_STORAGE_REQUEST") {
        const request: StorageRequest = {
          requestId: data.requestId,
          operation: data.operation,
          key: data.key,
          ciphertext: data.ciphertext,
          nonce: data.nonceValue,
          algorithm: data.algorithm,
          keyVersion: data.keyVersion
        };
        if (!isStorageRequest(request)) {
          channel.port1.postMessage({
            type: "APPBLOX_STORAGE_RESULT", appId, version, nonce,
            requestId: typeof data.requestId === "string" ? data.requestId.slice(0, 80) : "invalid_request",
            ok: false, error: "Invalid storage request."
          });
          return;
        }
        if (pendingRef.current) {
          respond(request, false, undefined, "Another permission request is already awaiting your decision.");
          return;
        }
        if (grantedActionsRef.current.has(requiredAction(request))) {
          void runRequest(request);
        } else {
          pendingRef.current = request;
          setPendingRequest(request);
          setNotice("");
        }
      }
    };
    channel.port1.onmessageerror = () => {
      finished = true;
      window.clearTimeout(timeout);
      setStatus("error");
      setError("The runtime bridge could not decode a message.");
    };
    channel.port1.start();
    portRef.current = channel.port1;

    const onLoad = () => {
      if (finished || initSent || !frame.contentWindow) return;
      initSent = true;
      frame.contentWindow.postMessage({
        type: "APPBLOX_RUNTIME_INIT", appId, version, nonce
      }, runtimeUrl.origin, [channel.port2]);
    };
    bootstrapRef.current = onLoad;
    if (frameLoadedRef.current) onLoad();

    return () => {
      finished = true;
      window.clearTimeout(timeout);
      bootstrapRef.current = null;
      portRef.current = null;
      channel.port1.close();
      channel.port2.close();
      pendingRef.current = null;
      grantedActionsRef.current.clear();
    };
  }, [appId, version, runtimeOrigin]);

  useEffect(() => {
    if (status !== "ready" || !portRef.current || renderedHtmlRef.current === html) return;
    renderedHtmlRef.current = html;
    portRef.current.postMessage({
      type: "APPBLOX_RENDER",
      appId,
      version,
      nonce: nonceRef.current,
      html
    });
  }, [html, status, appId, version]);

  async function approveRequest() {
    const request = pendingRef.current;
    if (!request || busy) return;
    const action = requiredAction(request);
    setBusy(true);
    setNotice("");
    try {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const response = await fetch(`/api/apps/${encodeURIComponent(appId)}/storage/consent`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actions: [action], expiresAt })
      });
      const body = await response.json().catch(() => ({})) as { grantId?: string; error?: string };
      if (!response.ok || !body.grantId) throw new Error(body.error || "Could not save your permission.");
      grantedActionsRef.current.add(action);
      setGrantIds((current) => [...current, body.grantId as string]);
      pendingRef.current = null;
      setPendingRequest(null);
      await runRequest(request);
      setNotice(`Storage ${action} access approved for 30 days.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Permission could not be saved.");
      respond(request, false, undefined, "Permission was not granted.");
      pendingRef.current = null;
      setPendingRequest(null);
    } finally {
      setBusy(false);
    }
  }

  function denyRequest() {
    const request = pendingRef.current;
    if (request) respond(request, false, undefined, "You declined this app storage request.");
    pendingRef.current = null;
    setPendingRequest(null);
    setNotice("Storage request declined.");
  }

  async function revokeStorageAccess() {
    if (busy || grantIds.length === 0) return;
    setBusy(true);
    setNotice("");
    try {
      for (const grantId of grantIds) {
        const response = await fetch(`/api/apps/${encodeURIComponent(appId)}/storage/consent?grantId=${encodeURIComponent(grantId)}`, {
          method: "DELETE", credentials: "same-origin", cache: "no-store"
        });
        if (!response.ok) throw new Error("Could not revoke every storage permission. Try again.");
      }
      grantedActionsRef.current.clear();
      setGrantIds([]);
      setNotice("App storage access has been revoked.");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not revoke app storage access.");
    } finally {
      setBusy(false);
    }
  }

  const action = pendingRequest ? requiredAction(pendingRequest) : null;

  return (
    <section className="runtime-shell" aria-label="Isolated app preview">
      <div className="runtime-toolbar">
        <span>ISOLATED APP RUNTIME</span>
        <span role="status">{status === "ready" ? "Frame ready" : status === "error" ? "Unavailable" : "Connecting…"}</span>
      </div>
      {status === "error" ? <p className="runtime-error">{error}</p> : null}
      {pendingRequest ? (
        <div role="dialog" aria-modal="true" aria-labelledby="runtime-consent-title" style={{ padding: 16, margin: 12, border: "1px solid #6559a8", borderRadius: 12, background: "#171525", color: "#f5f3ff" }}>
          <h2 id="runtime-consent-title" style={{ fontSize: 16, margin: "0 0 8px" }}>Allow app storage access?</h2>
          <p style={{ fontSize: 13, lineHeight: 1.5, color: "#cbc6df" }}>
            This app is requesting permission to {action === "read" ? "read" : "write or delete"} its own saved data. Access is limited to this app and your account, and expires in 30 days. You can revoke it later.
          </p>
          <p style={{ fontSize: 12, color: "#aaa2c8" }}>App ID: {appId} · Storage key: {pendingRequest.key}</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={() => void approveRequest()} disabled={busy}>Allow for 30 days</button>
            <button type="button" onClick={denyRequest} disabled={busy}>Deny</button>
          </div>
        </div>
      ) : null}
      {notice ? <p role="status" style={{ margin: "8px 12px", fontSize: 12, color: "#b9b1d5" }}>{notice}</p> : null}
      {grantIds.length > 0 ? <button type="button" onClick={() => void revokeStorageAccess()} disabled={busy} style={{ margin: "8px 12px" }}>Revoke app storage access</button> : null}
      <iframe
        ref={frameRef}
        onLoad={() => {
          frameLoadedRef.current = true;
          bootstrapRef.current?.();
        }}
        title="AppBlox isolated app runtime"
        src={`${runtimeOrigin}/?appId=${encodeURIComponent(appId)}&version=${version}`}
        referrerPolicy="no-referrer"
        allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"
      />
    </section>
  );
}
