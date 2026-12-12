# AppBlox platform architecture

AppBlox is a multi-tenant, web-first AI application ecosystem with Android and iOS wrappers. The platform owns identity, authorization, consent, data-vault policy, AI routing, app publication, moderation, and audit infrastructure. Creator apps execute in constrained runtimes and use platform APIs rather than unrestricted infrastructure credentials.

## First public launch
The first public launch is scoped to a secure app builder, the central AI Gateway, and ten apps. AppBlox-managed AI is the default; BYOK is optional. The exact ten-app catalogue and acceptance criteria must be confirmed before release.

## Logical layers
1. Experience: web portal, creator studio, app player, Android wrapper, iOS wrapper.
2. Identity: authentication, sessions, MFA, profiles, creator tenants, memberships.
3. Policy: authorization, consent, purpose limitation, data classification, compliance gates.
4. Data: user vault, app-scoped storage, creator content, encrypted object storage, relational records.
5. AI: Adaptive Data Washing Gateway, AI Gateway, credential broker, orchestration, provider adapters, response inspection.
6. App platform: secure builder, templates, versioning, build pipeline, sandbox runtime, catalogue.
7. Trust: app review, moderation, abuse prevention, audit, incident response.
8. Operations: observability, backups, deployment, disaster recovery, compliance evidence.

## Identity and tenancy
A person has one AppBlox identity. A creator is a tenant; an app belongs to one creator tenant. A user may use many apps, but app access is scoped to app ID, tenant ID, user ID, purpose, data categories, actions, and grant expiry. Never infer data permission from login, friendship, subscription, or installation.

## Hybrid data sharing
Basic profile fields may be shared only under platform-defined defaults and user controls. Email, phone, legal identity, financial, health, business-confidential, and other sensitive categories are not exposed by default. Grants include app ID, tenant ID, fields/categories, read/write scope, purpose, expiry, consent version, revocation state, and audit reference. All vault access passes through a server-side permission gateway.

## AI processing and payer choice
Every AI operation follows: authenticate -> authorize app/purpose -> validate consent -> classify -> adaptive washing -> resolve the user's selected eligible credential source -> route -> inspect response -> deliver authorized result -> audit. AppBlox-managed AI is the default. If user and creator BYOK are both available, the user selects the source per app or request. Quota exhaustion or provider failure never silently changes who pays. No generated app may call an external provider directly with protected AppBlox data.

## Isolation, recovery and administration
Creator code runs in a separately-originated sandbox with a narrow capability bridge. Restrict network egress, cookies, storage, navigation, and APIs. Super Admin has no standing ability to decrypt private user data or reveal provider credentials. Exceptional private-data recovery is possible only through an explicit user-authorized recovery flow using the user's key plus an encrypted recovery mechanism. Recovery attempts must be scoped, time-limited, and audited; no universal administrator decrypt key exists.

## Deployment
Use separate development, staging and production environments; separate credentials and encryption keys; managed secret storage; encrypted backups; immutable audit storage; monitored deployment pipelines; and tested rollback/restore procedures.
