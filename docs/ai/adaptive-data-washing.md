# Adaptive Data Washing Gateway — initial policy engine

## Enforcement path
Every AI generation request passes through the server-side washing policy before provider dispatch. The gateway authenticates the caller, verifies creator membership or active app installation and creator-enabled AI policy, validates external-processing consent, evaluates the declared classification plus supported high-confidence indicators, records a privacy-safe decision, and only then reserves usage and calls the configured provider.

A failed audit write is fail-closed: no provider request is made. Requests declared sensitive or matching supported high-risk indicators are blocked before dispatch. General/personal requests receive field-level transforms for detected email addresses, phone-like strings, credentials, and government-identifier patterns.

## Current policy
- Policy identifier: `adaptive-wash-v1`.
- Sensitive classification is blocked.
- High-confidence payment-card (Luhn), government-ID-like, health-context, and financial-account-context indicators are blocked.
- Email, phone, and credential patterns are replaced with `[REDACTED]` before provider dispatch.
- The request body is never written to the privacy audit table. Audit metadata includes purpose, declared/effective classifications, category labels, transformation labels, aggregate counts, policy version, payer/provider and allow/block decision.
- Direct anon/authenticated table access is revoked. The SECURITY DEFINER audit writer is executable only by `service_role`; the route invokes it through a server-only service client only after authenticating the caller and verifying creator membership or active installation with the caller's session. The writer independently verifies the supplied user ID's creator or installed-app entitlement. The service-role key must never enter browser/runtime bundles.

## Limitations and safety boundary
This is a conservative deterministic first policy engine, not complete DLP, semantic classification, anonymisation, or a guarantee that sensitive information cannot reach a provider. Pattern and keyword detectors have false negatives and false positives; names, contextual disclosures, images, attachments, encoded content, and novel identifiers are not comprehensively inspected. Caller-supplied classification is not trusted as the sole control. The policy blocks detected high-risk categories rather than attempting to redact them.

Provider processing and retention remain subject to provider terms. External-processing consent remains mandatory. Do not describe this as GDPR/DPDP certification or production-ready protection. Independent privacy/security review, adversarial tests, processor terms, retention controls, and legal review remain release gates.

## Automated tests
Run `npm test` for the Node washing-policy, gateway-execution, and app-entitlement suites. It covers declared-sensitive blocking, supported card/government-ID/health/financial indicators, contact and credential redaction, input immutability, ordinary general prompts, and a non-Luhn number false-positive check. The CI workflow runs this suite before typecheck and build.

Node tests cover the deterministic policy function and the injected gateway execution boundary. The gateway tests verify that audit errors/exceptions stop before reservation/provider dispatch, blocked content is not dispatched, reservation failures stop dispatch, provider failures finalize as failed without fallback, and the provider dependency receives only the washed message array. The pgTAP suite in `supabase/tests/0006_adaptive_ai_data_washing.test.sql` checks database grants, the server-only writer boundary, malformed metadata rejection, and append-only update/delete rejection; it still requires execution against a local/test Supabase database. These are service-boundary tests with mocked dependencies, not a live Next.js route, Supabase, or provider integration test. Encoded/obfuscated payloads, attachments, images, semantic inference, and broad adversarial bypass coverage remain unimplemented.

## Validation required
Apply migrations `0005`, `0006`, and `0007` in order, run `npm test`, `supabase test db`, typecheck/build, verify audit-table access and app-install entitlement enforcement against a real Supabase test project, and perform a live route/provider integration test in a controlled environment. The authored tests and CI changes have not been executed in this environment.
