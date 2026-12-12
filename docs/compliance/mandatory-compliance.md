# Mandatory compliance and governance

**Policy:** compliance controls are mandatory for platform services and creator apps. They are release gates, not optional add-ons.

## Scope
Maintain a jurisdiction-and-feature applicability register. Evaluate privacy, consumer, payments, tax, intellectual property, accessibility, child safety, cybersecurity, AI, and sector-specific obligations for each market and feature. GDPR and India's DPDP framework are assessment areas; applicability and commencement details require current legal review.

## App lifecycle gates
1. Creator onboarding: terms, required verification, disclosures, contractual acceptance.
2. Design review: data inventory, purposes, lawful basis, categories, retention, processors, transfers, user rights.
3. Build review: secure coding, permissions, secrets, sandboxing, accessibility, AI gateway use.
4. Pre-publication: scanning, privacy assessment, security tests, provider review, notices, human review for elevated risk.
5. Release approval: no unresolved critical/high findings; required evidence and accountable owner.
6. Continuous monitoring: material changes, complaints, incidents, vulnerabilities, provider policy changes.
7. Enforcement: remediation, restricted processing, suspension/unpublishing, appeal, documented reinstatement.

## Evidence
For each app release store app/version/tenant IDs, data inventory, purposes, permissions, consent wording/version, retention, processor/provider list, scan/test results, reviewer, decision, exceptions, and approval timestamp. Protect evidence and apply retention limits.

## User rights
Provide access, correction, deletion, portability, consent withdrawal, grievance, and legally required restriction/objection workflows. Verify identity proportionately, track deadlines, propagate requests to processors, and retain only legally required records.

## Vendor and AI governance
Maintain provider register: purpose, data categories, regions, subprocessors, retention, training use, security, contract terms, deletion, incident notice, transfer mechanism, and approved data classes. Block routing when required review or contractual controls are absent.

## Incidents and assurance
Maintain tested incident response, severity model, evidence preservation, notification decision process, contact tree, applicable notification timelines, and post-incident review. Before production, complete qualified legal review, privacy impact assessment where required, threat modeling, independent penetration testing, supply-chain review, and operational readiness review.

## Enforcement
Automated checks cannot decide every legal question. Ambiguous/high-risk cases require qualified human review. Failed mandatory gates block publication or affected processing. Platform approval is not a guarantee of creator legal compliance.

## Launch checklist
- [ ] Applicable-law register reviewed by counsel.
- [ ] Notices, terms, processor agreements, and transfer terms approved.
- [ ] Data inventory, purpose, lawful basis, retention, and rights workflows verified.
- [ ] Consent and revocation tested end to end.
- [ ] Security/privacy assessments completed.
- [ ] Incident and breach procedures rehearsed.
- [ ] Vendor/AI provider due diligence complete.
- [ ] Accessibility, consumer, payment, tax, and child-safety reviews completed where applicable.
- [ ] Audit integrity and deletion behavior verified.
- [ ] Compliance and security owners assigned.
