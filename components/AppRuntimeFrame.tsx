"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  appId: string;
  version: number;
  html: string;
  runtimeOrigin: string;
};

type RuntimeStatus = "connecting" | "ready" | "error";

function makeNonce() {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export default function AppRuntimeFrame({ appId, version, html, runtimeOrigin }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<RuntimeStatus>("connecting");
  const [error, setError] = useState("");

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
        setError("The runtime returned an invalid or stale handshake message.");
        return;
      }
      if (data.type === "APPBLOX_RUNTIME_READY" && !finished) {
        channel.port1.postMessage({ type: "APPBLOX_RENDER", appId, version, nonce, html });
      } else if (data.type === "APPBLOX_RENDERED") {
        finished = true;
        window.clearTimeout(timeout);
        setStatus("ready");
      } else if (data.type === "APPBLOX_CAPABILITY_DENIED") {
        // Intentionally no capability fallback: this runtime release grants none.
      }
    };
    channel.port1.onmessageerror = () => {
      finished = true;
      window.clearTimeout(timeout);
      setStatus("error");
      setError("The runtime bridge could not decode a message.");
    };
    channel.port1.start();

    const onLoad = () => {
      if (finished || initSent || !frame.contentWindow) return;
      initSent = true;
      frame.contentWindow.postMessage({
        type: "APPBLOX_RUNTIME_INIT",
        appId,
        version,
        nonce
      }, runtimeUrl.origin, [channel.port2]);
    };
    frame.addEventListener("load", onLoad);

    return () => {
      finished = true;
      window.clearTimeout(timeout);
      frame.removeEventListener("load", onLoad);
      channel.port1.close();
      channel.port2.close();
    };
  }, [appId, version, html, runtimeOrigin]);

  return (
    <section className="runtime-shell" aria-label="Isolated app preview">
      <div className="runtime-toolbar">
        <span>ISOLATED APP RUNTIME</span>
        <span role="status">{status === "ready" ? "Frame ready" : status === "error" ? "Unavailable" : "Connecting…"}</span>
      </div>
      {status === "error" ? <p className="runtime-error">{error}</p> : null}
      <iframe
        ref={frameRef}
        title="AppBlox isolated app runtime"
        src={`${runtimeOrigin}/?appId=${encodeURIComponent(appId)}&version=${version}`}
        referrerPolicy="no-referrer"
        allow="camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'"
      />
    </section>
  );
}
