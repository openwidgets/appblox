# AI Gateway implementation boundary

This first server-side slice is intentionally narrow.

## Request flow
1. Authenticate with the AppBlox Supabase session.
2. Validate the app, explicit payer source, external-processing consent, classification and bounded messages.
3. Authorize either creator owner/admin/developer access or an active installation of the exact public, published app. Require creator-enabled AI policy and enforce its per-user request/output limits.
4. Reject sensitive-classification requests. Best-effort washing redacts common email, phone, PAN-like, Aadhaar-like and credential patterns.
5. Reserve per-user/per-app daily allowance in PostgreSQL before provider dispatch.
6. Resolve one server-configured provider/model and its server-only AppBlox credential.
7. Call the provider adapter and finalize usage metadata. No prompts or responses are written to the usage ledger.

## Supported provider configuration
- `APPBLOX_AI_PROVIDER=openai|anthropic`
- `APPBLOX_AI_MODEL=<exact model identifier>`
- `APPBLOX_AI_ALLOWED_MODELS=<comma-separated exact allowlist>`
- `APPBLOX_OPENAI_API_KEY` or `APPBLOX_ANTHROPIC_API_KEY`

Keys must be configured as server-side secrets in the deployment platform. Never use `NEXT_PUBLIC_` for provider credentials.

## Payer choice and no silent fallback
The request must explicitly specify `payerSource`. Only `appblox` is enabled in this slice. Requests selecting `user_byok` or `creator_byok` stop with an explicit unavailable response; they do not fall back to AppBlox billing. Provider failover and cross-provider fallback are intentionally absent.

## Data washing limits
The current washing function is a best-effort regex pass, not anonymisation, a complete DLP engine, or a guarantee against sensitive data leakage. Requests marked sensitive are blocked. Personal classification is currently allowed only after explicit external-processing consent and still receives the baseline regex pass; this is not a substitute for the full Adaptive Data Washing Gateway. The response reports aggregate redaction counts, never matched source values.

## Quotas and metering
The database function rechecks creator membership or active installation, published/public status for end users, and creator-enabled AI policy while reserving usage atomically. The creator policy defaults to 10 requests per user/day (configurable 1–100) and 1,024 max output tokens (configurable up to 2,048); additional hard caps remain 30,000 reserved output tokens and 300,000 input characters per user/app/day. This is protective metering, not monetary billing. Provider-reported token counts are recorded without prompts or completions.

## Not implemented
- User/creator BYOK credential onboarding, encrypted storage, rotation and revocation.
- Full Data Washing Gateway, data-classification inference, prompt/response policy inspection and streaming.
- AI budgets in currency, creator-funded allowances, paid app entitlements and refunds.
- Model routing/fallback, embeddings, RAG, reranking, tool calls, agents and multimodal handling.
- Distributed rate limits, abuse detection, provider retention controls and independent security review.
