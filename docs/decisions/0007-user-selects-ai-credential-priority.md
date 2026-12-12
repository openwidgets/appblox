# ADR 0007: User selects the AI credential source per app or request

- Status: Accepted
- Decision: If user-owned and creator-owned AI credentials are both available, the user chooses which eligible source to use per app or per request. The user may also select AppBlox-managed AI where available.
- Rationale: The person initiating the AI operation should have clear control over which account is charged.
- Consequences: Source choice is explicit and visible. No silent payer substitution or automatic fallback to a different credential owner is permitted.
