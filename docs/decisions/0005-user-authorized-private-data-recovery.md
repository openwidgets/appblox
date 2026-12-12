# ADR 0005: Exceptional private-data recovery requires user authorization

- Status: Accepted
- Decision: Super Admin has no standing ability to decrypt private user data. Exceptional access or recovery may occur only through an explicit user-authorized recovery flow.
- Recovery model: User-controlled encryption key plus an encrypted recovery mechanism. The user remains the authorizing party. The platform must not create a universal administrator decrypt key or a hidden bypass.
- Controls: Recovery must be purpose-bound, narrowly scoped, time-limited, strongly authenticated, auditable, and followed by user notification where appropriate. Recovery secrets and private content must not be exposed to ordinary support or administrator interfaces.
- Rationale: Allow users to recover access while preserving private-by-default data protection and preventing silent administrative access.
- Consequences: Cryptographic construction, key wrapping, backup custody, recovery UX, re-keying, and loss scenarios require a separate security-reviewed design and testing before production. A user-authorized recovery process must not be described as zero-knowledge against the recovery mechanism unless the implemented cryptography actually supports that claim.
