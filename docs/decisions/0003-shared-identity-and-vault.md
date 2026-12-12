# ADR 0003: Shared identity with scoped data permissions

- Status: Accepted
- Decision: One AppBlox identity can use multiple apps, while each app receives only explicitly authorized data scopes.
- Rationale: Shared identity should improve continuity without creating blanket creator access.
- Consequences: Grants bind app, creator tenant, user, fields/categories, read/write actions, purpose, expiry, and policy version. Grants are revocable and audited. Sensitive data is not shared by default.
