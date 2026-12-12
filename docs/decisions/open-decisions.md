# Open architecture decisions

The following decisions remain open. Decisions recorded in numbered ADRs are finalized and must not be treated as unresolved.

1. **App runtime isolation:** select and validate the separate-origin sandbox and network egress architecture.
2. **Native wrapper technology:** evaluate Capacitor or equivalent against app-store policies and required native integrations.
3. **Initial ten-app catalogue:** confirm the exact ten app names, owners, readiness, and launch acceptance criteria. The launch count and platform scope are finalized; the catalogue contents are not.
4. **AppBux model:** define whether credits are non-transferable, redeemable, withdrawable, or usage entitlements; obtain legal/payment review before launch.
5. **Recovery mechanism implementation details:** select the cryptographic recovery construction, key derivation/wrapping approach, backup format, user experience, and recovery testing. The user-key plus encrypted recovery principle and user authorization requirement are finalized.
