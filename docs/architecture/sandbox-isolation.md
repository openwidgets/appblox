# AppBlox isolated app runtime and sandbox architecture

**Status:** architecture baseline; implementation pending. This document is a security requirement, not evidence that the controls are deployed or independently validated.

## Security objective

Creator-authored app code is untrusted. A published app must not inherit the AppBlox portal's origin, cookies, session, storage, DOM, secrets, or ambient authority. The platform shell remains the trusted control plane; the app frame is a constrained presentation/runtime plane.

The browser sandbox is one layer in a defence-in-depth design. It does not replace server-side authorization, network controls, abuse detection, secure build infrastructure, or security testing.

## Trust boundaries

1. **Platform control plane** — AppBlox web origin. Owns authentication, creator workspace, app catalogue, consent UI, permission decisions, AI Gateway, billing, and audit.
2. **Untrusted app origin** — a separately registrable site controlled by AppBlox (not merely a subdomain of the authenticated platform site), with no shared cookies or authentication session. Use an isolated origin per app or per app deployment where practical. Never host creator code on the platform origin.
3. **Capability broker** — trusted server-side APIs and a narrow browser bridge. Every operation is authenticated and authorized against the current user, app, tenant, purpose, capability grant, and policy version.
4. **External services** — AI providers, app-requested APIs, storage, and other third parties. No direct access is implicit; each path is mediated and disclosed.

## Browser frame baseline

- Embed the app from the isolated site in a cross-origin iframe.
- Start with a restrictive sandbox attribute. The baseline is 'allow-scripts' only; add an individual token only after a documented threat review and test. Do not combine 'allow-scripts' and 'allow-same-origin' for untrusted creator content.
- Do not grant top navigation, popups, popup escape, downloads, or presentation permissions by default. Any exception needs a narrowly scoped capability and explicit review.
- Do not expose parent DOM references, framework objects, authentication tokens, Supabase clients, service-role credentials, provider keys, or internal API URLs to app code.
- Do not rely on iframe sandboxing alone. Verify site isolation, cross-origin policy, browser support, frame lifecycle, navigation behavior, and deployment headers in supported browsers.
- Apply a restrictive Content Security Policy to the app response. Initial policy: default-src 'none'; allow only required same-origin app assets and narrowly approved data/blob image/media sources; set connect-src 'none', object-src 'none', base-uri 'none', form-action 'none', and an explicit frame-ancestors allowlist. Relax directives only for a reviewed feature.
- Set appropriate Permissions-Policy, Referrer-Policy: no-referrer, and X-Content-Type-Options: nosniff. Do not enable camera, microphone, geolocation, clipboard, payment, USB, serial, or other device APIs in the frame by default.
- Do not store platform credentials or sensitive user data in app-origin local storage, IndexedDB, caches, or service workers.

## Bridge protocol

The app receives capabilities, not credentials.

- Bootstrap the frame with a fresh, short-lived, single-use nonce bound to the user session, app ID, deployment version, and expected frame instance.
- Establish a dedicated MessageChannel after validating the exact iframe window reference and bootstrap state. Transfer only the scoped message port; do not accept ambient window.postMessage commands after bootstrap.
- Validate message schema, size, rate, request ID, replay state, capability name, and argument types on both sides. Reject unknown methods and stale ports.
- Bind each bridge request to the server-verified user, app, tenant, purpose, and grant. Never trust app-supplied user or tenant IDs as authorization facts.
- Enforce capability-specific read/write scopes, field allowlists, expiry, consent version, and revocation on the server for every operation.
- Close the port and invalidate outstanding requests on logout, app switch, frame navigation, deployment change, permission revocation, or session expiry.
- Return minimal structured results. Never return provider keys, session cookies, raw vault records, service-role tokens, or unrestricted database access.

Initial capability set should be deliberately small: app-scoped key/value storage, user-approved profile fields, approved file picker/import/export, and explicit share-sheet requests. Add camera, location, notifications, contacts, or other native capabilities only through a separate user permission prompt and platform bridge.

## Network egress

The initial public runtime should have no arbitrary network egress from creator code.

- Browser CSP blocks direct network connections by default. Also enforce egress at the server/network layer; CSP alone is not a sufficient security boundary.
- If an app needs an external API, it requests a declared integration. The platform validates the destination, purpose, data categories, user consent, tenant policy, and provider terms.
- Route approved calls through a server-side egress broker with per-app allowlists, per-user authorization, outbound DNS and IP validation, private/link-local/loopback address blocking, redirect revalidation, TLS verification, method/header restrictions, request and response size limits, timeouts, rate limits, and audit events.
- Defend against DNS rebinding, alternate IP encodings, IPv4/IPv6 edge cases, redirects, proxy abuse, and metadata-service access. Re-resolve and validate destinations at connection time.
- Strip cookies, authorization headers, and hop-by-hop headers unless a specific integration securely manages its own credential. Never forward AppBlox session cookies.
- Do not offer a generic URL-fetch endpoint to app code. Avoid unrestricted server-side request forgery paths.
- AI requests go only through the Adaptive Data Washing Gateway and central AI Gateway. Provider credentials stay in the credential broker and never enter the frame or app bundle.

## Storage and identity

- Platform identity is never represented by a reusable bearer token inside the app frame.
- App storage is partitioned by user, creator tenant, app, and environment. Enforce quotas, retention, deletion, and access policy server-side.
- The app cannot enumerate other apps, tenants, users, vault records, or app secrets.
- Shared profile and vault fields are exposed only through explicit grants and the permission gateway. Login, installation, subscription, or social connection does not imply data access.
- Treat imported files and app-produced output as untrusted. Apply content-type validation, malware scanning where appropriate, size limits, safe filenames, and download response headers.

## Build and publication pipeline

- Treat source code, dependencies, templates, build scripts, generated assets, and app metadata as untrusted input.
- Build in an ephemeral isolated worker with no production credentials, no access to the platform database, restricted egress, resource quotas, and a clean workspace per build.
- Pin dependencies and lockfiles; scan dependencies and generated artifacts; detect secrets; enforce size and manifest limits; record provenance and immutable artifact digests.
- Publish immutable versioned artifacts. A rollback selects a previously approved digest; it does not mutate a live artifact in place.
- Review permissions and integrations at submission and whenever the manifest, dependencies, code, or requested capabilities materially change.
- Do not execute creator code in the Next.js server process or the trusted platform origin.

## Resource and abuse controls

Apply per-app and per-user CPU/time, memory, storage, message-rate, request-count, bandwidth, build-duration, and concurrency quotas. Detect runaway loops, abusive messaging, phishing UI, deceptive permission prompts, crypto-mining, scraping, spam, and attempts to bypass policy. Provide kill switches, app suspension, version rollback, user reporting, and auditable enforcement.

## Required verification before production

- Cross-origin isolation tests prove an app cannot read platform DOM, cookies, local storage, session state, or secrets.
- Bridge tests cover spoofed source windows, malformed/oversized messages, replay, confused-deputy attempts, stale grants, revocation races, frame reloads, and concurrent app sessions.
- Egress tests cover DNS rebinding, redirects, private IPs, IPv6, metadata endpoints, unusual URL encodings, oversized responses, timeouts, and credential leakage.
- CSP and browser tests cover script injection, navigation, popup attempts, form submission, downloads, service workers, storage, and supported mobile browsers.
- Build pipeline tests verify ephemeral isolation, no production credentials, dependency policy, secret scanning, immutable artifacts, and rollback.
- Threat-model review, penetration test, privacy assessment, incident playbook, and release approval are mandatory.

## Explicit non-goals and limitations

An iframe is not a complete security boundary. Browser vulnerabilities, malicious dependencies, compromised build infrastructure, unsafe bridge methods, permissive CSP, or server-side proxy flaws can still cause compromise. This architecture must be implemented, tested, and independently reviewed before AppBlox can describe its app runtime as secure.
