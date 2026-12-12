# AppBlox isolated runtime host

A separate-origin Node.js service. It never evaluates creator source in its
own document. Each build runs in a nested iframe with an opaque origin
(sandbox allows scripts only), a restrictive CSP that blocks fetch/XHR/WebSocket and external subresources,
forms, nested frames, and inherited AppBlox cookies and storage. A
navigate-to directive is defense in depth; browser support varies.

## Deploy

Deploy this directory as a container on a dedicated HTTPS origin, separate
from the AppBlox web application. Configure APPBLOX_PARENT_ORIGIN as the exact
public AppBlox origin (no path, credentials, query, fragment, wildcard, or
trailing slash). PORT is optional and defaults to 3000.

From the repository root:

    docker build -f runtime-host/Dockerfile -t appblox-runtime .
    docker run --rm -p 3000:3000 -e APPBLOX_PARENT_ORIGIN=https://appblox.example.com appblox-runtime

Terminate TLS at a trusted reverse proxy or hosting platform. Do not expose
the runtime on the same origin as AppBlox. Set the AppBlox server-only
APPBLOX_RUNTIME_ORIGIN to the exact HTTPS origin of this service. Never use a
NEXT_PUBLIC variable for either setting.

## Trust boundary

- Response CSP frame-ancestors is pinned to exactly the configured AppBlox origin.
- The global handshake checks event.source, exact event.origin, app ID,
  immutable version, per-load nonce, and exactly one transferred MessagePort.
- Creator HTML is inserted only into a nested iframe with allow-scripts and
  without allow-same-origin, forms, popups, downloads, or top-navigation.
- A CSP meta policy is inserted before creator markup and scripts. It blocks
  network connections, external resources, forms, nested frames, workers, and
  plugin content. Inline scripts/styles and data/blob media are permitted.
- The nested opaque-origin frame receives a dedicated MessagePort. Its storage
  requests are validated and relayed to the AppBlox parent bridge; server-side
  consent and authorization remain authoritative.
- The only wildcard target origin is the one-time MessagePort transfer to the
  nested opaque-origin frame. An opaque origin cannot be addressed with a
  concrete targetOrigin. Source, opaque origin, session envelope, and port are
  checked. The AppBlox parent/runtime handshake always uses the exact origin.

## Validation

    npm --prefix runtime-host test
    APPBLOX_PARENT_ORIGIN=https://appblox.example.com npm --prefix runtime-host start

The root npm test suite also runs these runtime-host unit tests.

## Limits and release checks

This host is a security boundary, not a certification. CSP enforcement and navigate-to support vary across browsers. CSP does not
reliably prevent every form of top-level or self-navigation egress in every
browser. This implementation does not provide independent server-side egress filtering, immutable artifact signing, malware review, or
creator publishing/review/rollback. The AppBlox parent supplies the published
HTML document; the host does not independently verify an artifact digest.

Before production, test supported browsers for frame-origin isolation,
opaque-origin behavior, storage/cookie isolation, malicious HTML/JS payloads,
CSP enforcement, navigation attempts, resource loading, message replay, and
storage consent/revocation. Deploy only after independent security review and
penetration testing.
