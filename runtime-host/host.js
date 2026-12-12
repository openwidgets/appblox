(() => {
  "use strict";

  const config = window.APPBLOX_RUNTIME_CONFIG || {};
  const status = document.getElementById("runtime-status");
  const appFrame = document.getElementById("creator-app");
  const params = new URLSearchParams(window.location.search);
  const appId = params.get("appId") || "";
  const version = Number(params.get("version"));
  const maxHtmlBytes = 512 * 1024;
  let initialized = false;
  let bridgePort = null;
  let bridgeNonce = "";

  function fail(message) {
    if (bridgePort) bridgePort.close();
    bridgePort = null;
    status.hidden = false;
    status.querySelector("h1").textContent = "App unavailable";
    status.querySelector("p:last-child").textContent = message;
    appFrame.hidden = true;
    appFrame.srcdoc = "";
  }

  function validPlatformOrigin(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.origin === value && url.username === "" && url.password === "";
    } catch {
      return false;
    }
  }

  function validUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }

  function validNonce(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{40,64}$/.test(value);
  }

  if (!validPlatformOrigin(config.platformOrigin)) {
    fail("Runtime deployment is not configured with an exact trusted AppBlox platform origin.");
    return;
  }
  if (!validUuid(appId) || !Number.isSafeInteger(version) || version < 1) {
    fail("The app deployment reference is invalid.");
    return;
  }

  function onBootstrap(event) {
    if (initialized || event.origin !== config.platformOrigin || event.source !== window.parent) return;
    const data = event.data;
    const port = event.ports && event.ports[0];
    if (!data || data.type !== "APPBLOX_RUNTIME_INIT" || data.appId !== appId ||
        data.version !== version || !validNonce(data.nonce) || !port) return;

    initialized = true;
    bridgePort = port;
    bridgeNonce = data.nonce;
    window.removeEventListener("message", onBootstrap);

    bridgePort.onmessage = onBridgeMessage;
    bridgePort.onmessageerror = () => fail("The secure runtime channel could not decode a message.");
    bridgePort.start();
    bridgePort.postMessage({ type: "APPBLOX_RUNTIME_READY", appId, version, nonce: bridgeNonce });
  }

  function onBridgeMessage(event) {
    const data = event.data;
    if (!data || data.nonce !== bridgeNonce || data.appId !== appId || data.version !== version) {
      fail("The runtime channel received an invalid or stale message.");
      return;
    }

    if (data.type === "APPBLOX_RENDER") {
      if (typeof data.html !== "string" || new TextEncoder().encode(data.html).byteLength > maxHtmlBytes) {
        fail("The app payload is invalid or exceeds the runtime size limit.");
        return;
      }
      // Creator markup runs only in a nested opaque-origin frame. This frame receives no
      // AppBlox cookies, credentials, storage, network access, or platform DOM references.
      const policy = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'\">";
      appFrame.srcdoc = "<!doctype html><html><head><meta charset=\"utf-8\">" + policy +
        "<meta name=\"referrer\" content=\"no-referrer\"></head><body>" + data.html + "</body></html>";
      appFrame.hidden = false;
      status.hidden = true;
      bridgePort.postMessage({ type: "APPBLOX_RENDERED", appId, version, nonce: bridgeNonce });
      return;
    }

    if (data.type === "APPBLOX_CLOSE") {
      fail("This app session has ended.");
      return;
    }

    // No capabilities are enabled in this first runtime slice. In particular, app code
    // cannot obtain identity, profile, vault, storage, AI, or network access.
    bridgePort.postMessage({
      type: "APPBLOX_CAPABILITY_DENIED",
      requestId: typeof data.requestId === "string" ? data.requestId.slice(0, 80) : null,
      reason: "No runtime capabilities are enabled for this deployment.",
      appId,
      version,
      nonce: bridgeNonce
    });
  }

  // App-frame messages are intentionally not bridged to the platform. This prevents an
  // unreviewed app message from becoming an ambient authority or confused-deputy path.
  window.addEventListener("message", (event) => {
    if (event.source !== appFrame.contentWindow || event.origin !== "null") return;
    // Capability requests are denied locally; no user or tenant data is returned.
    try {
      event.source.postMessage({ type: "APPBLOX_CAPABILITY_DENIED", reason: "No capabilities enabled." }, "*");
    } catch {
      // Ignore messages from a frame that has navigated or closed.
    }
  });

  window.addEventListener("message", onBootstrap);
})();
