(() => {
  "use strict";
  const config = window.AppBloxRuntimeConfig;
  const params = new URLSearchParams(window.location.search);
  const appId = params.get("appId") || "";
  const version = Number(params.get("version"));
  const status = document.getElementById("runtime-status");
  const root = document.getElementById("app-frame-root");
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const noncePattern = /^[A-Za-z0-9_-]{20,128}$/;
  if (!config || typeof config.parentOrigin !== "string" || !uuidPattern.test(appId) ||
      !Number.isSafeInteger(version) || version < 1) {
    status.textContent = "Invalid runtime configuration."; return;
  }
  let parentPort = null, sessionNonce = "", childPort = null;
  const pendingStorageRequests = new Set();
  const bridgeRequestTimes = [];

  function childBootstrap() {
    let port = null, session = null, seq = 0;
    const pending = new Map();
    const send = (operation, values) => new Promise((resolve, reject) => {
      if (!port || !session) return reject(new Error("App storage bridge is not ready."));
      const requestId = "r" + Date.now().toString(36) + "_" + (++seq).toString(36);
      pending.set(requestId, { resolve, reject });
      port.postMessage({ type: "APPBLOX_STORAGE_REQUEST", appId: session.appId, version: session.version, nonce: session.nonce, requestId, operation, ...values });
    });
    window.addEventListener("message", function initialize(event) {
      const data = event.data;
      if (event.source !== window.parent || event.origin !== "null" || !data ||
          data.type !== "APPBLOX_CHILD_INIT" || !data.appId || !Number.isSafeInteger(data.version) ||
          typeof data.nonce !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(data.nonce) ||
          event.ports.length !== 1 || port) return;
      session = { appId: data.appId, version: data.version, nonce: data.nonce };
      port = event.ports[0];
      port.onmessage = ({ data: result }) => {
        if (!result || result.type !== "APPBLOX_STORAGE_RESULT" || result.appId !== session.appId ||
            result.version !== session.version || result.nonce !== session.nonce || typeof result.requestId !== "string") return;
        const waiter = pending.get(result.requestId);
        if (!waiter) return;
        pending.delete(result.requestId);
        if (result.ok === true) waiter.resolve(result.result);
        else waiter.reject(new Error(typeof result.error === "string" ? result.error : "App storage request failed."));
      };
      port.start();
      window.dispatchEvent(new Event("appblox:ready"));
    });
    const storage = Object.freeze({
      get: (key) => send("get", { key }),
      put: (record) => send("put", { key: record && record.key, ciphertext: record && record.ciphertext,
        nonceValue: record && record.nonce, algorithm: record && record.algorithm, keyVersion: record && record.keyVersion }),
      delete: (key) => send("delete", { key })
    });
    Object.defineProperty(window, "AppBlox", { value: Object.freeze({ storage }), writable: false, configurable: false });
  }
  const childBridge = "(" + childBootstrap.toString() + ")();";
  function validEnvelope(data) {
    return data && typeof data === "object" && data.appId === appId && data.version === version && data.nonce === sessionNonce;
  }
  function withChildPolicy(documentHtml) {
    const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; navigate-to 'none'; frame-src 'none'; worker-src 'none'";
    const injected = '<meta http-equiv="Content-Security-Policy" content="' + policy + '"><script>' + childBridge + '</script>';
    return documentHtml.replace(/<head([^>]*)>/i, (match) => match + injected);
  }
  function rejectSession(message) {
    status.textContent = message;
    if (parentPort) parentPort.close();
    if (childPort) childPort.close();
    parentPort = null; childPort = null;
  }
  function render(documentHtml) {
    if (typeof documentHtml !== "string" || documentHtml.length > 1000000 || !/<head(?:\\s[^>]*)?>/i.test(documentHtml)) {
      rejectSession("App build is invalid or exceeds the runtime size limit."); return;
    }
    if (childPort) childPort.close();
    pendingStorageRequests.clear();
    root.replaceChildren();
    const frame = document.createElement("iframe");
    frame.title = "Isolated creator app";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.setAttribute("allow", "");
    frame.addEventListener("load", () => {
      const channel = new MessageChannel();
      childPort = channel.port1;
      childPort.onmessage = ({ data }) => {
        if (!validEnvelope(data) || data.type !== "APPBLOX_STORAGE_REQUEST" ||
            typeof data.requestId !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(data.requestId) ||
            !["get", "put", "delete"].includes(data.operation) ||
            typeof data.key !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(data.key)) return;
        const reject = (message) => childPort.postMessage({
          type: "APPBLOX_STORAGE_RESULT", appId, version, nonce: sessionNonce,
          requestId: data.requestId, ok: false, error: message
        });
        if (pendingStorageRequests.has(data.requestId)) { reject("Duplicate storage request ID."); return; }
        if (pendingStorageRequests.size >= 8) { reject("Too many storage requests are in progress."); return; }
        const now = Date.now();
        while (bridgeRequestTimes.length && bridgeRequestTimes[0] < now - 60000) bridgeRequestTimes.shift();
        if (bridgeRequestTimes.length >= 60) { reject("Storage request rate limit reached."); return; }
        if (data.operation === "put" &&
            (typeof data.ciphertext !== "string" || data.ciphertext.length < 1 || data.ciphertext.length > 90000 ||
             typeof data.nonceValue !== "string" || data.nonceValue.length < 1 || data.nonceValue.length > 128 ||
             data.algorithm !== "AES-256-GCM" || typeof data.keyVersion !== "string" ||
             data.keyVersion.length < 1 || data.keyVersion.length > 64)) { reject("Invalid encrypted storage envelope."); return; }
        bridgeRequestTimes.push(now);
        pendingStorageRequests.add(data.requestId);
        parentPort.postMessage(data);
      };
      childPort.start();
      // A sandboxed opaque origin cannot be addressed by a concrete targetOrigin.
      frame.contentWindow.postMessage({ type: "APPBLOX_CHILD_INIT", appId, version, nonce: sessionNonce }, "*", [channel.port2]);
      parentPort.postMessage({ type: "APPBLOX_RENDERED", appId, version, nonce: sessionNonce });
      status.textContent = "Isolated app loaded";
    }, { once: true });
    frame.srcdoc = withChildPolicy(documentHtml);
    root.append(frame);
  }
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.origin !== config.parentOrigin) return;
    const data = event.data;
    if (!data || data.type !== "APPBLOX_RUNTIME_INIT" || data.appId !== appId ||
        data.version !== version || typeof data.nonce !== "string" || !noncePattern.test(data.nonce) ||
        event.ports.length !== 1 || parentPort) return;
    sessionNonce = data.nonce;
    parentPort = event.ports[0];
    parentPort.onmessage = ({ data: message }) => {
      if (!validEnvelope(message)) { rejectSession("A stale or invalid bridge message was rejected."); return; }
      if (message.type === "APPBLOX_RENDER") render(message.html);
      else if (message.type === "APPBLOX_STORAGE_RESULT") {
        if (typeof message.requestId !== "string" || !pendingStorageRequests.has(message.requestId)) return;
        pendingStorageRequests.delete(message.requestId);
        if (childPort) childPort.postMessage(message);
      }
      else rejectSession("An unexpected bridge message was rejected.");
    };
    parentPort.start();
    parentPort.postMessage({ type: "APPBLOX_RUNTIME_READY", appId, version, nonce: sessionNonce });
    status.textContent = "Secure bridge established";
  });
})();
