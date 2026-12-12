(() => {
  "use strict";

  const config = window.APPBLOX_RUNTIME_CONFIG || {};
  const status = document.getElementById("runtime-status");
  const appFrame = document.getElementById("creator-app");
  const params = new URLSearchParams(window.location.search);
  const appId = params.get("appId") || "";
  const version = Number(params.get("version"));
  const maxHtmlBytes = 512 * 1024;
  const maxBridgeBytes = 96 * 1024;
  let initialized = false;
  let bridgePort = null;
  let bridgeNonce = "";
  const pendingStorageRequests = new Set();
  const bridgeRequestTimes = [];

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

  function validRequestId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(value);
  }

  function safeSize(value, maxBytes) {
    try {
      return new TextEncoder().encode(JSON.stringify(value)).byteLength <= maxBytes;
    } catch {
      return false;
    }
  }

  function validStorageRequest(data) {
    if (!data || data.type !== "APPBLOX_STORAGE_REQUEST" || !validRequestId(data.requestId) ||
        !safeSize(data, maxBridgeBytes)) return false;
    if (data.operation === "get" || data.operation === "delete") {
      return typeof data.key === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(data.key);
    }
    if (data.operation === "put") {
      return typeof data.key === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(data.key) &&
        typeof data.ciphertext === "string" && data.ciphertext.length <= 90000 &&
        typeof data.nonce === "string" && data.nonce.length <= 128 &&
        data.algorithm === "AES-256-GCM" &&
        typeof data.keyVersion === "string" && data.keyVersion.length >= 1 && data.keyVersion.length <= 64;
    }
    return false;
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
      if (!safeSize(data, maxHtmlBytes + 4096)) {
        fail("The app payload is invalid or exceeds the runtime size limit.");
        return;
      }
      if (typeof data.html !== "string" || new TextEncoder().encode(data.html).byteLength > maxHtmlBytes) {
        fail("The app payload is invalid or exceeds the runtime size limit.");
        return;
      }
      const policy = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'\">";
      appFrame.srcdoc = "<!doctype html><html><head><meta charset=\"utf-8\">" + policy +
        "<meta name=\"referrer\" content=\"no-referrer\"></head><body>" + data.html + "</body></html>";
      appFrame.hidden = false;
      status.hidden = true;
      bridgePort.postMessage({ type: "APPBLOX_RENDERED", appId, version, nonce: bridgeNonce });
      return;
    }

    if (!safeSize(data, maxBridgeBytes)) {
      fail("The runtime channel received an oversized message.");
      return;
    }

    if (data.type === "APPBLOX_STORAGE_RESULT" && validRequestId(data.requestId)) {
      if (!pendingStorageRequests.has(data.requestId)) return;
      pendingStorageRequests.delete(data.requestId);
      try {
        appFrame.contentWindow?.postMessage({
          type: "APPBLOX_STORAGE_RESULT",
          requestId: data.requestId,
          ok: data.ok === true,
          result: data.ok === true ? data.result : undefined,
          error: data.ok === true ? undefined : String(data.error || "Storage request failed.").slice(0, 180)
        }, "*");
      } catch {
        // Ignore a frame that has navigated or closed.
      }
      return;
    }

    if (data.type === "APPBLOX_CLOSE") {
      fail("This app session has ended.");
      return;
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== appFrame.contentWindow || event.origin !== "null") return;
    const data = event.data;
    if (!validStorageRequest(data)) {
      try {
        event.source.postMessage({
          type: "APPBLOX_STORAGE_RESULT",
          requestId: data && validRequestId(data.requestId) ? data.requestId : "invalid_request",
          ok: false,
          error: "Unsupported or invalid storage request."
        }, "*");
      } catch {
        // Ignore a frame that has navigated or closed.
      }
      return;
    }

    if (!bridgePort || !initialized) {
      event.source.postMessage({ type: "APPBLOX_STORAGE_RESULT", requestId: data.requestId, ok: false, error: "Runtime bridge is not ready." }, "*");
      return;
    }
    if (pendingStorageRequests.has(data.requestId)) {
      event.source.postMessage({ type: "APPBLOX_STORAGE_RESULT", requestId: data.requestId, ok: false, error: "Duplicate request ID." }, "*");
      return;
    }
    if (pendingStorageRequests.size >= 8) {
      event.source.postMessage({ type: "APPBLOX_STORAGE_RESULT", requestId: data.requestId, ok: false, error: "Too many storage requests are in progress." }, "*");
      return;
    }
    const now = Date.now();
    while (bridgeRequestTimes.length && bridgeRequestTimes[0] < now - 60000) bridgeRequestTimes.shift();
    if (bridgeRequestTimes.length >= 60) {
      event.source.postMessage({ type: "APPBLOX_STORAGE_RESULT", requestId: data.requestId, ok: false, error: "Storage request rate limit reached." }, "*");
      return;
    }
    bridgeRequestTimes.push(now);
    pendingStorageRequests.add(data.requestId);

    bridgePort.postMessage({
      type: "APPBLOX_STORAGE_REQUEST",
      appId,
      version,
      nonce: bridgeNonce,
      requestId: data.requestId,
      operation: data.operation,
      key: data.key,
      ciphertext: data.ciphertext,
      nonceValue: data.nonce,
      algorithm: data.algorithm,
      keyVersion: data.keyVersion
    });
  });

  window.addEventListener("message", onBootstrap);
})();
