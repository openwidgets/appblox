# AppBlox

AppBlox is an AI-native application ecosystem: people discover and use apps, creators build and publish apps, and both can use a shared identity, permission system, data vault, and provider-neutral AI gateway.

> **Project status:** early implementation scaffold. This repository is not production-ready and does not claim legal compliance or security certification.

## Finalized launch decisions

- **AI key selection:** when user and creator keys are both available, the user chooses the source per app or request.
- **AI launch model:** AppBlox-managed AI is the default launch experience; user and creator BYOK are optional choices.
- **Private-data administration:** Super Admin has no standing access to decrypt private user data. Exceptional access is only through a user-authorized recovery flow.
- **Recovery ownership:** the user key is paired with an encrypted recovery mechanism. The user remains the authorizing party; no universal administrator decrypt key is created.
- **First public launch:** secure app builder, central AI Gateway, and ten launch apps.

The exact names and readiness of all ten apps remain a catalogue-planning task; the launch count and core platform scope are finalized.

## Product principles

1. **One identity, scoped permissions.** A user's AppBlox identity works across apps, but data access is never implied by identity alone.
2. **Private by default.** Creators and apps cannot read a user's private vault unless the user grants specific, revocable permission.
3. **Adaptive privacy is mandatory.** Every external AI request passes through the AppBlox Data Washing Gateway.
4. **AppBlox AI first, BYOK optional.** All AI sources use one controlled gateway, and users control the payer choice when multiple sources are available.
5. **Tenant isolation.** Creator tenants, apps, users, and credentials remain isolated.
6. **Compliance is a release requirement.** Apps and platform services must pass applicable policy checks before launch and after material changes.
7. **Web-first, native-capable.** The web platform is the source of truth; Android and iOS wrappers expose controlled native capabilities.
8. **Auditable administration.** Super Admin manages platform operations and can facilitate only user-authorized exceptional recovery; no standing private-data decryption or provider-secret access.

## Architecture domains

- Identity, sessions, MFA, profiles, and creator tenants
- Consent, policy evaluation, and a user-controlled data vault
- Adaptive Data Washing Gateway and AI response inspection
- AI Gateway, BYOK credential brokerage, and orchestration
- Secure app builder, creator studio, runtime, sandbox, and publishing pipeline
- Ten-app launch catalogue, discovery, reviews, social features, marketplace, and virtual economy
- Android/iOS wrappers and native capability bridge
- Compliance operations, audit, moderation, and platform administration
- Infrastructure, observability, backups, and incident response

See [docs/architecture/overview.md](docs/architecture/overview.md), [docs/privacy/adaptive-data-washing.md](docs/privacy/adaptive-data-washing.md), [docs/ai/ai-gateway.md](docs/ai/ai-gateway.md), and [docs/compliance/mandatory-compliance.md](docs/compliance/mandatory-compliance.md).

## Current implementation status

The repository contains an early vertical slice, not a production platform.

Implemented:
- Supabase-authenticated creator workspace and private app drafts.
- HTML/CSS/JavaScript editing, private mutable draft persistence, immutable numbered snapshots, and isolated preview support.
- A separately deployable runtime host and published-app launch route. Creator code is not executed on the AppBlox origin; runtime deployment and browser security validation are still required.
- A creator release workflow: submit an immutable snapshot, record security/privacy/content-rights attestations, explicitly publish, and roll back to a previously reviewed snapshot. A published app keeps serving its current release while a later candidate is under review.
- Server/database controls prevent browser clients from directly changing publication state or editing immutable snapshots.
- Central AI Gateway foundation with server-side provider adapters, explicit payer source and external-processing consent, heuristic data washing, sensitive-classification blocking, and usage reservations. Only AppBlox-managed AI is enabled; user/creator BYOK, monetary billing and provider failover remain unavailable.
- End-user app installation and creator-controlled AI policy foundation.

The release attestation is a creator self-review, not an independent AppBlox moderation, malware, security, or legal review. Runtime host deployment, independent artifact signing/digest verification, malware scanning, browser matrix and network-egress testing, independent penetration testing, and legal/privacy review remain release gates. The data-washing implementation is heuristic and does not guarantee anonymisation. The storage envelope label does not implement client-side encryption or zero-knowledge key management.

Still unimplemented or incomplete: production vault encryption and recovery, secure BYOK onboarding/rotation, full billing and AppBux economy, production-grade DLP, AI streaming/RAG/agents/multimodal orchestration, mobile wrappers, complete social/marketplace features, ten launch apps, independent app moderation, and production security/compliance operations. The exact ten-app catalogue remains to be finalized.

## Development

The scaffold uses Next.js + TypeScript with Supabase/PostgreSQL services.

1. Install the supported Node.js LTS release.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env.local` and configure development credentials.
4. Apply migrations in `supabase/migrations` to a disposable development project, in numeric order.
5. Run `npm run dev`.

Never commit secrets, production data, private keys, service-role credentials, or real user data.

## Security and compliance status

- Adaptive privacy is a mandatory architecture requirement; it is not yet a deployed guarantee.
- No AI provider call should be implemented outside the central gateway.
- The creator workspace RPC derives the creator identity from `auth.uid()`; app draft writes are constrained by tenant membership policies. Review and test RLS policies in a disposable Supabase project before deployment.
- Do not claim GDPR, India DPDP, or other legal compliance solely because controls exist in code. Applicability, notices, contracts, rights workflows, retention, incident response, and independent review must be assessed for each launch jurisdiction.
- Public launch is blocked until security review, privacy assessment, penetration testing, backup/restore testing, and compliance sign-off are complete.

## Contributing

Changes affecting identity, permissions, encryption, data processing, AI routing, payments, moderation, or compliance require an architecture decision record, tests, and security/privacy review. See [CONTRIBUTING.md](CONTRIBUTING.md).


## App runtime

Published app launch is gated behind a separately hosted runtime. See [the runtime deployment and bridge contract](docs/runtime/published-app-runtime.md) before configuring `APPBLOX_RUNTIME_ORIGIN`. Creator code is not executed on the AppBlox origin.


## Isolated runtime host

The published-app launch path uses a separately deployed runtime service. The
container implementation lives in `runtime-host/`; it must run on its own
HTTPS origin and be configured with the exact AppBlox origin through
`APPBLOX_PARENT_ORIGIN`. Configure the AppBlox web deployment with the
server-only `APPBLOX_RUNTIME_ORIGIN`. See
`docs/runtime/published-app-runtime.md` for deployment and security
requirements. The host is not automatically deployed with the main app, and
production enablement still requires browser security testing and independent
review.
