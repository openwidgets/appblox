# Native mobile wrapper requirements

The AppBlox web platform remains the source of truth for app logic, identity, permissions, and data. Android and iOS wrappers provide a native-feeling shell and controlled device capabilities.

Required capability bridge: camera/photo picker, file access, push notifications, biometric re-authentication, share sheet, deep links, haptics, secure credential storage, offline cache, and optional location. Each capability requires user-facing permission, purpose limitation, platform-specific handling, and audit where appropriate.

Do not expose arbitrary native APIs to creator apps. Use an allowlisted bridge with app identity, permission checks, origin validation, and scoped tokens. Review app-store rules for meaningful native functionality, digital goods, subscriptions, privacy disclosures, and account deletion before submission.
