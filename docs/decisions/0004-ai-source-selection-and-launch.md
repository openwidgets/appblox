# ADR 0004: User-selected AI source with AppBlox AI as launch default

- Status: Accepted
- Decision: AppBlox-managed AI is the default AI experience for public launch. User-owned BYOK and creator-tenant BYOK are optional alternatives. When more than one eligible source is available, the user chooses the source per app or per request.
- Billing: AppBlox-managed usage is covered by the applicable AppBlox plan/allowance; user BYOK usage is billed by the user's provider account; creator BYOK usage is billed by the creator's provider account. Creator-funded allowances and paid app features must be separately disclosed and authorized.
- Enforcement: All sources use the same AI Gateway and Adaptive Data Washing Gateway. Apps cannot access credentials or override the user's source selection. Quota exhaustion or provider failure must not silently switch the payer. Model fallback may not change credential owner without authorization.
- Rationale: Provide a simple default while preserving user control, provider choice, and transparent billing.
- Consequences: The AI Gateway must expose eligible source choices, enforce ownership and budgets, record payer/source metadata, and require consent before any payer change.
