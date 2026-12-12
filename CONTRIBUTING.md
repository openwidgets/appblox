# Contributing to AppBlox

Cross-cutting changes require an architecture decision record. Keep tenant boundaries and least privilege explicit. Never call external AI providers outside the central gateway. Never log secrets, raw private-vault records, or unredacted sensitive prompts. Add tests for authorization, consent, tenant isolation, failure behavior, and deletion.

## Pull request checklist
- [ ] Threat model and data-flow impact considered.
- [ ] Permissions and consent are least-privilege.
- [ ] Data washing and fail-closed behavior tested.
- [ ] Secrets stay server-side and out of client bundles.
- [ ] Audit events contain no unnecessary sensitive content.
- [ ] Accessibility and mobile behavior considered.
- [ ] Documentation and migrations/rollback steps updated.
- [ ] Applicable compliance and security review completed.

Use synthetic data in development. Never connect development builds to production databases or provider credentials.
