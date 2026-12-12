# ADR 0004: AppBlox-managed AI is the launch default

- Status: Accepted
- Decision: AppBlox-managed AI is the default AI experience for public launch. User-owned BYOK and creator-tenant BYOK are optional alternatives.
- Billing: AppBlox-managed usage is covered by the applicable AppBlox plan/allowance; user BYOK usage is billed by the user's provider account; creator BYOK usage is billed by the creator's provider account. Creator-funded allowances and paid app features must be separately disclosed and authorized.
- Enforcement: All sources use the same AI Gateway and Adaptive Data Washing Gateway. Credentials are never exposed to creator apps or browser code. Quotas, budgets, and payer ownership are enforced centrally.
- Rationale: Provide a simple, consistent default while allowing creators and users to bring their own provider accounts.
- Consequences: The AI Gateway must support AppBlox-managed entitlements and optional user/creator BYOK connections, with transparent usage metering and billing ownership.
