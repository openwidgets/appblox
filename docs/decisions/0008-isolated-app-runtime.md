# ADR 0008: Isolated runtime for creator-authored apps

- **Status:** Accepted as the target architecture; implementation pending.
- **Date:** 2026-12-12
- **Owners:** AppBlox platform architecture and security

## Context

AppBlox allows creators to build and publish apps that run for users under a shared AppBlox identity. Creator-authored code is untrusted and must not inherit the authority of the authenticated platform. The platform must preserve tenant isolation, user-controlled data permissions, protected AI credentials, and auditable capability grants.

A same-origin iframe or a browser-only sandbox with broad permissions would not provide the required separation. A generic server-side fetch proxy would create a serious server-side request forgery and credential-forwarding risk.

## Decision

1. Keep the authenticated AppBlox control plane and creator app runtime on **separately registrable origins** with no shared cookies or authentication session.
2. Execute untrusted app UI in a cross-origin iframe using a restrictive sandbox, starting with 'allow-scripts' only. Do not grant 'allow-same-origin' to creator code.
3. Treat the browser bridge as a capability interface, not an identity or credential channel. Bootstrap a per-frame, short-lived MessageChannel; validate every operation server-side against the authenticated principal and current app-scoped grant.
4. Deny arbitrary app network egress by default. Approved external integrations must use a dedicated, hardened egress broker with destination validation, per-app policy, user consent, quotas, and audit.
5. Route every AI operation through the Adaptive Data Washing Gateway and central AI Gateway. App code never receives provider credentials.
6. Build untrusted app artifacts in ephemeral isolated workers without production credentials or unrestricted network access. Publish immutable, versioned artifacts with provenance and rollback.
7. Enforce app-scoped storage, quotas, revocation, resource limits, moderation, and security review as platform services.

## Consequences

### Positive
- The platform origin's cookies, DOM, storage, and session are separated from creator code.
- Capabilities can be granted and revoked without exposing platform credentials.
- Network access and data sharing become explicit, inspectable policy decisions.
- Immutable artifacts and isolated builds improve provenance and rollback.

### Costs and trade-offs
- A separate registrable domain and deployment pipeline add DNS, certificate, CDN, monitoring, and operational work.
- Opaque-origin frames require a carefully designed message-port bootstrap and stricter browser testing.
- Apps that need network access, files, or device features must use reviewed platform capabilities or integrations.
- Some third-party scripts and SDKs will not work without explicit CSP and egress exceptions.
- Browser isolation is not a substitute for server-side authorization or independent penetration testing.

## Rejected alternatives

- **Same-origin app execution:** rejected because app code could inherit or attack the platform's browser security context.
- **Subdomain-only separation under the authenticated site:** rejected as the primary boundary because cookie/domain mistakes and shared-site assumptions can weaken isolation. A separately registrable site is the baseline.
- **Unrestricted direct browser networking:** rejected because it enables unreviewed data exfiltration and bypasses AppBlox policy.
- **Generic URL proxy:** rejected because it can become an SSRF primitive and leak internal services or credentials.
- **Passing access tokens or provider keys to app code:** rejected because creator code is untrusted and credentials must remain in trusted services.

## Implementation gates

This ADR does not mark the sandbox as implemented. Production use is blocked until the controls in [sandbox-isolation.md](../architecture/sandbox-isolation.md) have automated tests, threat-model review, independent penetration testing, and release approval.
