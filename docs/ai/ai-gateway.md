# AI Gateway and orchestration requirements

## Launch strategy
AppBlox-managed AI is the default launch experience. BYOK is an optional capability that users and creators can connect when they want to use their own provider accounts. All three sources—AppBlox-managed, user-owned, and creator-tenant credentials—must route through the same central AI Gateway and Adaptive Data Washing Gateway.

## Credential sources and billing
- **AppBlox-managed AI:** default when the app/user entitlement allows it; usage is charged or limited according to the AppBlox plan.
- **User-owned BYOK:** optional; the user pays their provider directly under that provider's terms.
- **Creator-tenant BYOK:** optional; the creator pays their provider directly under that provider's terms.
- **Creator-funded allowance or paid app feature:** only when clearly disclosed, authorized, and metered separately.

Credential owner determines billing responsibility. Never silently charge a user's key for another user's request or expose creator credentials to app users.

## Credential selection
When multiple credential sources are available, the user chooses the eligible source per app or per request. The selection must be visible, understandable, and changeable. AppBlox-managed AI is the default launch route unless the user selects an available BYOK option or an app has a clearly disclosed, user-authorized funding policy. Do not silently fall back to a different payer after quota exhaustion or provider failure; ask for authorization or stop with a clear message.

Isolate credentials by owner, tenant, provider, purpose, and allowed model. An app may declare supported providers and required capabilities, but cannot read credentials or override the user's payer choice.

## Gateway responsibilities
Authenticate caller; authorize app and purpose; invoke Adaptive Data Washing; resolve eligible credential; enforce quotas/budgets; select provider/model; normalize request/response; stream safely; inspect output; meter usage; write privacy-safe audit events.

## Orchestration
Provider adapters, model routing, fallback, structured output validation, embeddings, retrieval, reranking, tool/function calls, agent workflows, context management, streaming, and multimodal capabilities only where provider, consent, and policy permit. Model fallback must not change the credential owner or payer without explicit authorization.

## Secret handling
Store credentials in managed secret storage or an envelope-encrypted vault. Use workload identity and narrowly scoped decryption. Never return credentials to browser code, generated apps, logs, analytics, or model prompts. Support rotation, revocation, deletion, and usage limits. Super Admin cannot reveal provider secrets.

## Tool execution
Each tool has a schema, owner, permission scope, data classification, rate limit, and audit policy. Validate arguments and results. Retrieved documents and model outputs are untrusted. Require confirmation for payments, external messages, destructive operations, and other consequential actions.

## Provider due diligence
Document regions, retention, training use, subprocessors, security, contractual terms, deletion, incident notice, and supported data classes. Provider receives sanitized content and may process it under its terms; disclose this.


## Initial implementation status

A limited first server-side gateway slice exists. It authenticates the caller, authorizes creator membership or an active installation of a public published app, requires creator-enabled app AI policy plus explicit payer source and external-processing consent, applies best-effort regex redaction, blocks requests classified as sensitive, reserves per-user/per-app usage in PostgreSQL, and dispatches to one server-configured OpenAI or Anthropic model from an exact allowlist. It does not silently switch payers or providers.

Only AppBlox-managed credentials are supported. User BYOK and creator BYOK requests fail closed until credential onboarding and secure secret brokerage exist. End-user authorization now requires an active app installation and creator-enabled AI policy; creator owner/admins configure request and output ceilings through an API, but a creator-facing settings UI and live Supabase integration tests remain outstanding. Pattern redaction is not anonymisation or a complete Data Washing Gateway. Monetary budgets, complete billing, distributed abuse controls, provider failover, streaming, response inspection and orchestration features remain future work. See [ai-gateway-implementation.md](ai-gateway-implementation.md).
