# AppBlox

AppBlox is an AI-native application ecosystem: people discover and use apps, creators build and publish apps, and both can use a shared identity, permission system, data vault, and provider-neutral AI gateway.

> **Project status:** foundational architecture and implementation scaffold. This repository is not yet production-ready and does not claim legal compliance or security certification.

## Product principles

1. **One identity, scoped permissions.** A user's AppBlox identity works across apps, but data access is never implied by identity alone.
2. **Private by default.** Creators and apps cannot read a user's private vault unless the user grants specific, revocable permission.
3. **Adaptive privacy is mandatory.** Every external AI request passes through the AppBlox Data Washing Gateway.
4. **AI provider neutrality.** User BYOK, creator BYOK, and optional AppBlox-managed AI use one controlled gateway.
5. **Tenant isolation.** Creator tenants, apps, users, and credentials remain isolated.
6. **Compliance is a release requirement.** Apps and platform services must pass applicable policy checks before launch and after material changes.
7. **Web-first, native-capable.** The web platform is the source of truth; Android and iOS wrappers expose controlled native capabilities.
8. **Auditable administration.** Super Admin controls platform operations, not automatic access to private user content or encryption keys.

## Architecture domains

- Identity, sessions, MFA, profiles, and creator tenants
- Consent, policy evaluation, and a user-controlled data vault
- Adaptive Data Washing Gateway and AI response inspection
- AI Gateway, BYOK credential brokerage, and orchestration
- App builder, creator studio, runtime, sandbox, and publishing pipeline
- Discovery, reviews, social features, marketplace, and virtual economy
- Android/iOS wrappers and native capability bridge
- Compliance operations, audit, moderation, and platform administration
- Infrastructure, observability, backups, and incident response

See [docs/architecture/overview.md](docs/architecture/overview.md), [docs/privacy/adaptive-data-washing.md](docs/privacy/adaptive-data-washing.md), and [docs/compliance/mandatory-compliance.md](docs/compliance/mandatory-compliance.md).

## Current implementation status

The repository is being initialized from an architecture-first baseline. The earlier prototype and starter package are reference material, not evidence that the complete platform is implemented. Features described in the architecture documents are requirements until an implementation, tests, and operational evidence exist.

## Development

The initial scaffold is intended for a Next.js + TypeScript web application with Supabase/PostgreSQL services. Exact versions and scripts will be pinned in `package.json` as the application scaffold is committed.

1. Install the supported Node.js LTS release.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env.local` and configure development credentials.
4. Apply database migrations to a disposable development project.
5. Run `npm run dev`.

Never commit secrets, production data, private keys, service-role credentials, or real user data.

## Security and compliance status

- Adaptive privacy is a mandatory architecture requirement; it is not yet a deployed guarantee.
- No AI provider call should be implemented outside the central gateway.
- Do not claim GDPR, India DPDP, or other legal compliance solely because controls exist in code. Applicability, notices, contracts, rights workflows, retention, incident response, and independent review must be assessed for each launch jurisdiction.
- Production launch is blocked until security review, privacy assessment, penetration testing, backup/restore testing, and compliance sign-off are complete.

## Contributing

Changes affecting identity, permissions, encryption, data processing, AI routing, payments, moderation, or compliance require an architecture decision record, tests, and security/privacy review. See [CONTRIBUTING.md](CONTRIBUTING.md).
