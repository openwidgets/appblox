# Adaptive Data Washing Gateway

**Status:** mandatory architecture requirement; implementation and independent validation are pending.

## Objective
Apply adaptive, task-aware data minimization before information is sent to any external AI provider, regardless of whether credentials belong to the user, creator, or AppBlox. Inspect provider responses before returning them.

## Required request pipeline
1. Authenticate the requesting user and workload.
2. Resolve app, creator tenant, user, purpose, provider, model, and credential owner.
3. Enforce app permissions, consent, regional restrictions, and provider eligibility.
4. Classify prompt text, structured fields, documents, images, audio, metadata, and tool arguments.
5. Determine minimum information needed for the task.
6. Apply field removal, redaction, masking, generalization, pseudonymization, tokenization, aggregation, or approved encryption.
7. Check residual identification risk and policy.
8. Block, request narrowly scoped authorization, route to approved private processing, or continue with sanitized content.
9. Send only approved payload through the central AI gateway.
10. Inspect response for secrets, personal-data leakage, policy violations, and unsafe tool instructions.
11. Reconstruct tokenized values only in a trusted service when authorized and necessary.
12. Return the minimum authorized result and write a privacy audit event.

## Adaptive treatment
- Public data: may pass after purpose and provider checks.
- Basic profile: minimize identifiers and include only necessary fields.
- Personal data: redact or pseudonymize unnecessary identifiers; require lawful basis and applicable authorization.
- Financial/confidential business data: preserve only task-essential values; mask account identifiers and secrets; require scoped authorization.
- Highly sensitive data: default to block external processing; require a specifically approved use case and authorized provider/environment.
- Credentials and authentication secrets: always block from prompts, context, logs, and model-visible tool arguments.

## Fail closed
If classification, consent, provider policy, token mapping, or response inspection is unavailable or errors, do not send raw data. Explain the limitation and offer local/private processing or a reduced task.

## Tokenization
Store token maps separately from prompts and provider transcripts, encrypted with dedicated keys, scoped to one user/app/task, short-lived by default, and inaccessible to creators and providers. Never use deterministic global tokens that permit cross-app correlation.

## Multimodal content
Inspect document text, spreadsheet hidden sheets/comments, image OCR and metadata, speech transcripts, and tool payloads. Unsupported formats or low-confidence classification must be blocked or routed to restricted processing.

## Provider transparency
Evaluate provider retention, training use, region, subprocessors, contractual terms, and data controls. Disclose that the provider receives sanitized content. Washing reduces exposure but cannot guarantee anonymity or control provider retention.

## Audit
Record request ID, user/app/tenant IDs, purpose, data categories, transformations, provider/model, credential owner, policy version, decision, timestamp, and outcome. Do not log raw prompts, token maps, API keys, or unnecessary sensitive values.

## Acceptance criteria
No AI path bypasses the gateway; missing consent/classification fails closed; user and creator credentials never reach app code; response inspection precedes delivery; tenant isolation, revocation, deletion, and audit have automated tests.
