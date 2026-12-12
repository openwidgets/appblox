# ADR 0001: Adaptive privacy is mandatory

- Status: Accepted
- Decision: AppBlox uses adaptive, task-aware data washing for every external AI request and response.
- Rationale: Minimize exposure while preserving task utility where authorized.
- Requirements: classify all modalities; enforce consent and purpose; minimize/redact/pseudonymize; inspect responses; fail closed on uncertainty; audit without retaining unnecessary raw content.
- Consequences: All provider integrations use the central gateway. Direct provider calls from creator apps are prohibited for protected AppBlox data. Highly sensitive data defaults to blocked external processing unless a specifically approved and authorized path exists.
