# Published app runtime contract

The AppBlox web application does not execute creator HTML, CSS, or JavaScript on its own origin.

## Configuration

Set `APPBLOX_RUNTIME_ORIGIN` as a server-only environment variable to a bare HTTPS origin, for example `https://runtime.example.com`. It must be different from `NEXT_PUBLIC_APP_URL`. Do not set it as a `NEXT_PUBLIC_*` variable. The AppBlox launch route fails closed when the value is missing, malformed, same-origin, or not HTTPS (localhost is allowed for local development).

The runtime host is a separate deployment and is not included in this repository. A configured URL alone does not make an arbitrary host trusted: deploy and security-review the runtime host before enabling it.

## Required bridge protocol

1. The AppBlox page loads the runtime host at `/?appId=<uuid>&version=<integer>`.
2. The runtime host accepts `APPBLOX_RUNTIME_INIT` only from the exact configured AppBlox origin, validates the app/version/nonce envelope, and retains the transferred `MessagePort`.
3. The host replies on that port with `APPBLOX_RUNTIME_READY`, echoing appId, version, and nonce.
4. The host accepts `APPBLOX_RENDER` only for that app/version/nonce and renders the supplied document in a newly created nested iframe with a restrictive sandbox. Creator code must never run in the trusted runtime-host document.
5. The nested app frame must have an opaque origin (do not grant `allow-same-origin`), must not receive AppBlox cookies, credentials, storage, or host DOM access, and must have a restrictive Permissions Policy and network egress policy. Any bridge from the nested frame to the host must be narrowly allowlisted and validated.
6. The host replies with `APPBLOX_RENDERED` after the isolated document is installed. The AppBlox parent then treats the frame as ready.
7. Storage requests must be relayed only through the existing per-frame MessageChannel bridge and server-side consent checks. Installation alone is not storage consent.

All bridge messages must echo the current appId, immutable version, and per-load nonce. Reject stale, malformed, cross-app, cross-version, or unexpected message types. Do not use wildcard target origins for the parent/runtime handshake.

## Publication and version policy

The launch route requires an authenticated user, a public published app, an active installation, and an immutable `app_versions` row matching `apps.version`. Migration `0008_public_published_app_versions.sql` permits authenticated users to read only that current public version; creator membership remains the separate path for private version history.

This is a launch foundation, not a complete publishing workflow. There is no creator publish/review/rollback control yet. Do not manually mark apps published until a reviewed publishing flow and the runtime host are deployed.

## Validation still required

- Deploy and independently review the separate runtime host.
- Test browser-origin isolation, nested-frame sandbox flags, CSP, network egress, storage and cookie isolation, and malicious HTML/JS payloads.
- Apply migrations 0001–0008 to a disposable Supabase project and run the full pgTAP suite.
- Verify the public version policy with separate creator, installed-user, uninstalled-user, and anonymous sessions.
- Complete independent penetration testing before production release.
