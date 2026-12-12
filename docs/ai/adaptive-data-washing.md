# Adaptive Data Washing Gateway — initial policy engine

## Enforcement path
Every AI generation request passes through the server-side washing policy before provider dispatch. The gateway authenticates the caller, verifies creator membership and external-processing consent, evaluates the declared classification plus supported high-confidence indicators, records a privacy-safe decision, and only then reserves usage and calls the configured provider.

A failed audit write is fail-closed: no provider request is made. Requests declared sensitive or matching supported high-risk indicators are blocked before dispatch. General/personal requests receive field-level transforms for detected email addresses, phone-like strings, credentials, and government-identifier patterns.

## Current policy
- Policy identifier: `adaptive-wash-v1`.
- Sensitive classification is blocked.
- High-confidence payment-card (Luhn), government-ID-like, health-context, and financial-account-context indicators are blocked.
- Email, phone, and credential patterns are replaced with `[REDACTED]` before provider dispatch.
- The request body is never written to the privacy audit table. Audit metadata includes purpose, declared/effective classifications, category labels, transformation labels, aggregate counts, policy version, payer/provider and allow/block decision.
- Direct anon/authenticated table access is revoked. The SECURITY DEFINER writer derives the actor from `auth.uid()` and verifies creator membership.

## Limitations and safety boundary
This is a conservative deterministic first policy engine, not complete DLP, semantic classification, anonymisation, or a guarantee that sensitive information cannot reach a provider. Pattern and keyword detectors have false negatives and false positives; names, contextual disclosures, images, attachments, encoded content, and novel identifiers are not comprehensively inspected. Caller-supplied classification is not trusted as the sole control. The policy blocks detected high-risk categories rather than attempting to redact them.

Provider processing and retention remain subject to provider terms. External-processing consent remains mandatory. Do not describe this as GDPR/DPDP certification or production-ready protection. Independent privacy/security review, adversarial tests, processor terms, retention controls, and legal review remain release gates.

## Automated tests
Run `npm test` for the Node test suite. It covers declared-sensitive blocking, supported card/government-ID/health/financial indicators, contact and credential redaction, input immutability, ordinary general prompts, and a non-Luhn number false-positive check. The CI workflow runs this suite before typecheck and build.

These are unit tests of the deterministic policy function, not end-to-end provider, database, migration, RLS, or audit-trigger tests. Encoded/obfuscated payloads, attachments, images, semantic inference, and broad adversarial bypass coverage remain unimplemented.

## Validation required
Apply migrations `0005` and `0006` in order, run `npm test`, typecheck/build, verify audit-table access and fail-closed behavior against a real Supabase test project, and inspect provider-bound payloads in a controlled environment. The test suite and CI changes are authored but have not been executed in this environment.
