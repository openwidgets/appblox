# Initial threat model

## Assets
Identity/session tokens; user vault content; consent/grant records; creator source code; app secrets; user and creator AI credentials; tokenization maps; payment/wallet records; audit evidence; platform signing/deployment credentials.

## Trust boundaries
Client to API; creator sandbox to capability bridge; services to database/object storage; AI gateway to external providers; admin console to operations; build pipeline to deployed artifacts.

## Threats and controls
- Cross-tenant access: tenant-scoped authorization, database RLS, negative tests, never trust client-supplied tenant IDs.
- Creator code exfiltration: separate-origin sandbox, egress policy, capability allowlist, no ambient cookies/secrets.
- AI prompt leakage: mandatory washing, provider allowlist, no raw prompt logging, fail closed.
- BYOK theft: managed secret storage, envelope encryption, workload identity, no browser exposure, rotation/revocation.
- Prompt injection/tool abuse: treat retrieved/provider content as untrusted; per-tool authorization, schema validation, confirmation for consequential actions.
- Admin misuse: least privilege, just-in-time elevation, immutable audit, separation of duties, no universal decrypt key.
- Account takeover: MFA, secure sessions, anomaly detection, hardened recovery, session revocation.
- Supply-chain compromise: dependency pinning, lockfile, provenance, scanning, protected releases, secret scanning.
- Data loss/ransomware: encrypted backups, isolated backup credentials, restore drills, retention/deletion reconciliation.
- Abuse/fraud: rate limits, risk scoring, reporting, moderation, payment controls.

## Production prerequisites
Complete data-flow diagrams, STRIDE review per service, abuse-case analysis, key-management design, independent penetration test, remediation verification, and incident-response exercise.
