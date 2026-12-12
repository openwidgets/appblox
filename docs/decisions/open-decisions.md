# Open architecture decisions

Do not silently infer answers to these unresolved decisions.

1. AI credential priority: user BYOK first, creator BYOK first, or user-selected per app/request. Until decided, require explicit selection/policy.
2. Private-data recovery: user-controlled recovery only, trusted contacts/devices, or another encrypted recovery design. Do not create a universal administrator decrypt key.
3. App runtime isolation: select and validate the separate-origin sandbox and network egress architecture.
4. Native wrapper technology: evaluate Capacitor or equivalent against app-store policies and required native integrations.
5. Initial app portfolio: confirm which five additional apps join the original five prototype apps.
6. AppBux model: define whether credits are non-transferable, redeemable, withdrawable, or usage entitlements; obtain legal/payment review before launch.
