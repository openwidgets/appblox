# Published app runtime contract

The AppBlox web application does not execute creator HTML, CSS, or JavaScript
on its own origin. The repository now includes a separate-origin runtime host
under runtime-host/. The host is an independently deployed Node.js service;
it is not automatically deployed with the AppBlox web application.

## Configuration and deployment

Deploy runtime-host/ as a container on a dedicated HTTPS origin, separate
from the AppBlox web application. The runtime service requires
APPBLOX_PARENT_ORIGIN set to the exact public AppBlox origin. It rejects
wildcards, paths, credentials, query strings, fragments, trailing slashes,
and non-HTTPS production origins. PORT defaults to 3000.

Example from the repository root:

    docker build -f runtime-host/Dockerfile -t appblox-runtime .
    docker run --rm -p 3000:3000 -e APPBLOX_PARENT_ORIGIN=https://appblox.example.com appblox-runtime

Terminate TLS at a trusted reverse proxy or hosting platform. On the AppBlox
deployment, set APPBLOX_RUNTIME_ORIGIN as a server-only variable to the exact
HTTPS origin of this runtime service. It must differ from NEXT_PUBLIC_APP_URL.
Do not use NEXT_PUBLIC_* for either runtime configuration value. The launch
route fails closed when APPBLOX_RUNTIME_ORIGIN is missing, malformed, same
origin, or not HTTPS (localhost is allowed for local development).

## Bridge protocol

1. The AppBlox page loads the runtime host at
   /?appId=<uuid>&version=<integer>.
2. The host response sets frame-ancestors to exactly APPBLOX_PARENT_ORIGIN.
   It accepts APPBLOX_RUNTIME_INIT only when event.source is window.parent,
   event.origin is the exact configured AppBlox origin, the app ID and
   immutable version match the URL, the nonce is valid, and exactly one
   MessagePort is transferred.
3. The host replies on that port with APPBLOX_RUNTIME_READY, echoing appId,
   version, and nonce.
4. The host accepts APPBLOX_RENDER only for that app/version/nonce. Creator
   code is never evaluated in the trusted runtime-host document.
5. The host renders the document inside a nested iframe whose sandbox grants
   allow-scripts only. It does not grant allow-same-origin, forms, popups,
   downloads, top-navigation, or other capabilities. The child receives an
   opaque origin and no AppBlox cookies, credentials, host DOM, or host
   storage.
6. A CSP meta policy is inserted before creator markup and scripts. It blocks
   network connections, external resources, forms, nested frames, workers,
   and plugin content. Inline creator scripts/styles and data/blob media are
   permitted. The host response also applies a restrictive CSP, Permissions
   Policy, no-referrer policy, and nosniff.
7. The host replies with APPBLOX_RENDERED after the nested frame loads and its
   one-time bridge port is transferred.
8. Storage requests from the child are validated and relayed through the
   host's MessagePort to the AppBlox parent bridge. The parent API and database
   continue to enforce app/user scope and explicit consent; installation alone
   is not storage consent.

All parent/runtime bridge messages echo the current appId, immutable version,
and per-load nonce. The host rejects stale, malformed, cross-app,
cross-version, and unexpected message types. The parent/runtime handshake
uses the exact configured origin and never uses a wildcard target origin.
The only wildcard target origin is the one-time MessagePort transfer into the
nested opaque-origin frame, because opaque origins cannot be addressed using
a concrete targetOrigin; the host validates the source, null origin, session
envelope, and transferred port.

The child frame exposes a narrow AppBlox.storage API (get, put, delete). Put
accepts an opaque AES-256-GCM-labelled envelope; this does not mean AppBlox
currently provides client-side encryption or key management. Creators must
not treat the envelope label as proof of encryption. Server-side consent and
authorization remain authoritative.

## Publication and version policy

The authenticated launch route requires a public published app, an active
installation, and an immutable `app_versions` row matching
`apps.published_version`. `apps.version` is the monotonically increasing
snapshot sequence; it is not the public release pointer. The separate
`apps.pending_version` identifies a candidate under review. A published app
continues serving its current `published_version` while a new candidate is
reviewed.

Creator owners/admins can manage releases from
`/studio/apps/<appId>/releases`:
1. Submit an existing immutable version for review. The server refuses this
   action unless the separate HTTPS runtime origin is configured and valid.
2. Record explicit security, privacy/data-handling, and content-rights
   attestations for that exact candidate.
3. Explicitly publish the attested candidate. The database atomically changes
   the public version pointer; it does not mutate the snapshot.
4. Roll back only to a different immutable version with a prior approval
   record. Rollback changes the public pointer and records an audit event.

Migration 0009 adds release approvals/events and the
`published_version`/`pending_version` pointers. Migration 0010 prevents
browser clients from directly writing publication fields and revokes direct
app updates. Migration 0011 permits creators to prepare a new private
candidate snapshot for an already published app. Release actions use
authenticated SECURITY DEFINER RPCs that derive the actor from `auth.uid()`;
creator owner/admin membership and an active workspace are required.

The review checkboxes are a creator self-attestation, not an independent
AppBlox moderation, malware, security, or legal review. They do not replace
independent review before production. Direct manual changes to app status,
visibility, version pointers, or immutable snapshots are not a supported
publishing workflow.

## Validation and release gates

The runtime-host package has unit tests for exact-origin validation,
security headers, route validation, and dynamic parent-origin configuration.
The root npm test suite runs these tests and checks browser script syntax.

Still required before production:
- Deploy the host on a separate HTTPS origin and set both exact origin values.
- Test supported browsers for origin isolation, opaque-origin behavior,
  storage/cookie isolation, malicious HTML/JS, CSP, navigation, resource
  loading, message replay, and storage consent/revocation.
- Add independent network egress controls and artifact integrity verification;
  CSP and navigate-to support vary by browser and do not reliably prevent every
  self-navigation or top-level egress path.
- Complete independent creator/app review, immutable artifact signing and digest verification, and malware scanning.
- Apply migrations 0001–0008 to a disposable Supabase database and run all
  pgTAP tests.
- Complete independent security review and penetration testing.

This implementation is not a security certification and does not guarantee
GDPR/DPDP compliance. Browser CSP behavior varies; security testing on the
supported browser matrix remains mandatory.
