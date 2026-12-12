# AI Gateway and orchestration requirements

## Credential sources
- User-owned BYOK.
- Creator-tenant BYOK.
- Optional AppBlox-managed AI entitlement.
- Explicit creator-funded allowance or disclosed app-specific paid feature.

Credential owner determines billing responsibility. Never silently charge a user's key for another user's request or expose creator credentials to app users.

## Credential selection
Priority is an open product decision. Until selected, require explicit per-request or per-app policy; do not silently choose an owner. Isolate credentials by owner, tenant, provider, purpose, and allowed model.

## Gateway responsibilities
Authenticate caller; authorize app and purpose; invoke Adaptive Data Washing; resolve eligible credential; enforce quotas/budgets; select provider/model; normalize request/response; stream safely; inspect output; meter usage; write privacy-safe audit events.

## Orchestration
Provider adapters, model routing, fallback, structured output validation, embeddings, retrieval, reranking, tool/function calls, agent workflows, context management, streaming, and multimodal capabilities only where provider, consent, and policy permit.

## Secret handling
Store credentials in managed secret storage or an envelope-encrypted vault. Use workload identity and narrowly scoped decryption. Never return credentials to browser code, generated apps, logs, analytics, or model prompts. Support rotation, revocation, deletion, and usage limits. Super Admin cannot reveal provider secrets.

## Tool execution
Each tool has a schema, owner, permission scope, data classification, rate limit, and audit policy. Validate arguments and results. Retrieved documents and model outputs are untrusted. Require confirmation for payments, external messages, destructive operations, and other consequential actions.

## Provider due diligence
Document regions, retention, training use, subprocessors, security, contractual terms, deletion, incident notice, and supported data classes. Provider receives sanitized content and may process it under its terms; disclose this.
